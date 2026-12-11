// End-to-end verification of centralized Admin Category/Subcategory management
// and Seller Service integration across Admin, Seller, and Customer APIs.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

process.env.USE_MOCK_OTP = 'true';
process.env.ADMIN_GATEWAY_KEY = crypto.randomBytes(32).toString('hex');
process.env.LAUNDRY_UPLOAD_DIR = path.join(os.tmpdir(), `laundry-categories-${process.pid}`);

import express from 'express';
import { mainApiGateway } from './helpers/mainApiGateway.js';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;

import { notFound, errorHandler } from '../middleware/errors.js';
import { Customer } from '../models/Customer.js';
import { CustomerSession } from '../models/CustomerSession.js';
import { Shop } from '../models/Shop.js';
import { Category } from '../models/Category.js';
import { Subcategory } from '../models/Subcategory.js';
import { SellerService } from '../models/SellerService.js';
import { Zone } from '../models/Zone.js';
import { Order } from '../models/Order.js';
import { getSettings } from '../models/Settings.js';
import { categoryMediaRouter, subcategoryMediaRouter } from '../routes/categoryMedia.js';
import { migrateLegacyShopServices } from '../services/migration.js';
import { sha256 } from '../utils/otp.js';
import { dayKey, addDays } from '../utils/time.js';
import __mongodb_memory_server from 'mongodb-memory-server';
import __customer from '../routes/customer/index.js';
import __seller from '../routes/seller/index.js';
import __admin from '../routes/admin/index.js';

const PIN = { lat: 22.7533, lng: 75.8937 };
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
]);

let db;
let server;
let base;
const state = {};

async function call(url, { token, body, method = body ? 'POST' : 'GET', headers = {}, raw = false } = {}) {
  const isForm = body instanceof FormData;
  const response = await fetch(`${base}${url}`, {
    method,
    headers: {
      ...headers,
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body && !isForm && { 'content-type': 'application/json' }),
    },
    body: isForm ? body : body && JSON.stringify(body),
  });
  if (raw) return { status: response.status, buffer: Buffer.from(await response.arrayBuffer()), headers: response.headers };
  const data = response.status === 204 ? null : await response.json();
  return { status: response.status, data };
}

async function ok(url, options) {
  const res = await call(url, options);
  assert.ok(res.status < 300, `${url} -> ${res.status} ${JSON.stringify(res.data)}`);
  return res.data;
}

const adminHeaders = () => ({
  'x-gateway-key': process.env.ADMIN_GATEWAY_KEY,
  'x-gateway-role': 'admin',
  'x-admin-email': 'admin@realtime.test',
});

async function issueCustomerSession(customerId) {
  const token = crypto.randomBytes(24).toString('base64url');
  await CustomerSession.create({
    customer: customerId,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + 3600_000),
  });
  return token;
}

async function loginSeller(phone) {
  await ok('/seller/auth/otp', { body: { phone } });
  const res = await ok('/seller/auth/login', { body: { phone, otp: '1234' } });
  return res.token;
}

describe('Centralized Category & Subcategory Management with Seller Service Integration', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('laundry_categories_test'));
    await Promise.all([
      Category.syncIndexes(),
      Subcategory.syncIndexes(),
      SellerService.syncIndexes(),
      Order.syncIndexes(),
    ]);

    const app = express();
    app.use(express.json());
    app.use(mainApiGateway);
    app.use('/api/categories', categoryMediaRouter);
    app.use('/api/subcategories', subcategoryMediaRouter);
    app.use('/api/customer', __customer);
    app.use('/api/seller', __seller);
    app.use('/api/admin', __admin);
    app.use(notFound);
    app.use(errorHandler);
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}/api`;

    const settings = await getSettings();
    settings.orderRules = { minOrder: 20, codEnabled: true };
    await settings.save();

    await Zone.create({
      name: 'Indore Central',
      boundary: [
        { lat: 22.7, lng: 75.85 },
        { lat: 22.8, lng: 75.85 },
        { lat: 22.8, lng: 75.95 },
        { lat: 22.7, lng: 75.95 },
      ],
    });

    const customer = await Customer.create({
      name: 'Riya Sharma',
      phone: '9888800001',
      referralCode: 'CATTEST',
      joinedAt: new Date(),
      addresses: [
        { label: 'Home', line: '12 MG Road', area: 'Vijay Nagar', location: { lat: PIN.lat + 0.01, lng: PIN.lng } },
      ],
    });
    state.customerId = customer.id;
    state.addressId = customer.addresses[0].id;
    state.customerToken = await issueCustomerSession(customer._id);

    const shopA = await Shop.create({
      phone: '9888800002',
      ownerName: 'Amit Washer',
      name: 'Sparkle Clean',
      address: '21 AB Road',
      location: PIN,
      status: 'approved',
      open: true,
    });
    const shopB = await Shop.create({
      phone: '9888800003',
      ownerName: 'Neha Press',
      name: 'Crisp Care',
      address: '99 Palasia',
      location: PIN,
      status: 'approved',
      open: true,
    });
    state.shopAId = shopA.id;
    state.shopBId = shopB.id;
    state.sellerAToken = await loginSeller(shopA.phone);
    state.sellerBToken = await loginSeller(shopB.phone);
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await db?.stop();
  });

  it('Scenario 12: blocks unauthorized users & sellers from accessing Admin category/subcategory APIs and blocks seller category creation', async () => {
    assert.equal((await call('/admin/categories')).status, 401);
    assert.equal((await call('/admin/categories', { token: state.customerToken })).status, 401);
    assert.equal((await call('/admin/categories', { token: state.sellerAToken })).status, 401);
    assert.equal(
      (
        await call('/admin/subcategories', {
          method: 'POST',
          token: state.sellerAToken,
          body: { name: 'Hack' },
        })
      ).status,
      401,
    );

    assert.equal(
      (
        await call('/seller/categories', {
          method: 'POST',
          token: state.sellerAToken,
          body: { name: 'Own Category', type: 'wash-iron' },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call('/seller/subcategories', {
          method: 'POST',
          token: state.sellerAToken,
          body: { name: 'Own Subcategory' },
        })
      ).status,
      403,
    );
  });

  it('Scenario 1: Admin creates Laundry category with image, slug, and prevents duplicates', async () => {
    const form = new FormData();
    form.append('name', 'Laundry');
    form.append('description', 'Everyday garment care');
    form.append('displayOrder', '1');
    form.append('status', 'active');
    form.append('image', new Blob([PNG], { type: 'image/png' }), 'laundry.png');

    const { category } = await ok('/admin/categories', { headers: adminHeaders(), body: form });
    assert.equal(category.name, 'Laundry');
    assert.equal(category.slug, 'laundry');
    assert.equal(category.displayOrder, 1);
    assert.equal(category.status, 'active');
    assert.ok(category.imageUrl.startsWith(`/api/categories/${category.id}/image`));
    state.laundryId = category.id;

    // Verify public image endpoint streams the uploaded file
    const mediaPath = category.imageUrl.replace(/^\/api/, '');
    const mediaRes = await call(mediaPath, { raw: true });
    assert.equal(mediaRes.status, 200);
    assert.ok(mediaRes.buffer.length > 0);

    // Duplicate category name/slug is blocked (409)
    const dup = await call('/admin/categories', {
      headers: adminHeaders(),
      body: { name: 'laundry', status: 'active' },
    });
    assert.equal(dup.status, 409);

    // Second category for cross-category filtering & mismatch verification
    const second = await ok('/admin/categories', {
      headers: adminHeaders(),
      body: { name: 'Shoe & Bag Care', displayOrder: '2', status: 'active' },
    });
    state.shoeCatId = second.category.id;
  });

  it('Scenario 2: Admin creates Washing and Dry Cleaning subcategories under Laundry and enforces rules', async () => {
    const sub1 = await ok('/admin/subcategories', {
      headers: adminHeaders(),
      body: { categoryId: state.laundryId, name: 'Washing', displayOrder: 1, status: 'active' },
    });
    assert.equal(sub1.subcategory.name, 'Washing');
    assert.equal(sub1.subcategory.categoryId, state.laundryId);
    state.washingId = sub1.subcategory.id;

    const sub2 = await ok('/admin/subcategories', {
      headers: adminHeaders(),
      body: { categoryId: state.laundryId, name: 'Dry Cleaning', displayOrder: 2, status: 'active' },
    });
    state.dryCleaningId = sub2.subcategory.id;

    const subShoe = await ok('/admin/subcategories', {
      headers: adminHeaders(),
      body: { categoryId: state.shoeCatId, name: 'Sneaker Spa', displayOrder: 1, status: 'active' },
    });
    state.sneakerSubId = subShoe.subcategory.id;

    // Duplicate subcategory under same parent category rejected
    const dupSub = await call('/admin/subcategories', {
      headers: adminHeaders(),
      body: { categoryId: state.laundryId, name: 'WASHING' },
    });
    assert.equal(dupSub.status, 409);

    // Category listing displays updated associated subcategory count
    const catList = await ok('/admin/categories?search=Laundry', { headers: adminHeaders() });
    assert.equal(catList.categories.length, 1);
    assert.equal(catList.categories[0].subcategoriesCount, 2);
  });

  it('Scenario 3 & 4: Seller sees active categories dynamically and only child subcategories for selected category', async () => {
    const catRes = await ok('/seller/categories', { token: state.sellerAToken });
    assert.deepEqual(
      catRes.categories.map((c) => c.name),
      ['Laundry', 'Shoe & Bag Care'],
    );

    const subRes = await ok(`/seller/subcategories/${state.laundryId}`, { token: state.sellerAToken });
    assert.equal(subRes.categoryActive, true);
    assert.deepEqual(
      subRes.subcategories.map((s) => s.name),
      ['Washing', 'Dry Cleaning'],
    );
  });

  it("Scenario 5, 6 & 7: Seller saves Men's Shirt at ₹40 under Washing, rejects invalid combos/duplicates, and customer books it", async () => {
    // Scenario 7: Invalid category/subcategory pair rejected
    const mismatch = await call('/seller/services', {
      token: state.sellerAToken,
      body: {
        categoryId: state.shoeCatId,
        subcategoryId: state.washingId,
        itemName: "Men's Shirt",
        price: 40,
      },
    });
    assert.equal(mismatch.status, 400);

    // Invalid price <= 0 rejected
    const badPrice = await call('/seller/services', {
      token: state.sellerAToken,
      body: {
        categoryId: state.laundryId,
        subcategoryId: state.washingId,
        itemName: "Men's Shirt",
        price: 0,
      },
    });
    assert.equal(badPrice.status, 400);

    // Scenario 5 & 6: Valid save ignores spoofed sellerId and trims whitespace
    const created = await ok('/seller/services', {
      token: state.sellerAToken,
      body: {
        sellerId: state.shopBId,
        categoryId: state.laundryId,
        subcategoryId: state.washingId,
        itemName: "  Men's Shirt  ",
        price: 40,
      },
    });
    assert.equal(created.service.sellerId, state.shopAId);
    assert.equal(created.service.itemName, "Men's Shirt");
    assert.equal(created.service.price, 40);
    state.shirtServiceId = created.service.id;

    // Duplicate service submission prevented
    const dupService = await call('/seller/services', {
      token: state.sellerAToken,
      body: {
        categoryId: state.laundryId,
        subcategoryId: state.washingId,
        itemName: "men's shirt",
        price: 45,
      },
    });
    assert.equal(dupService.status, 409);

    // Appears in seller service list
    const myServices = await ok('/seller/services', { token: state.sellerAToken });
    assert.equal(myServices.services.length, 1);
    assert.equal(myServices.services[0].categoryName, 'Laundry');
    assert.equal(myServices.services[0].subcategoryName, 'Washing');

    // Admin sees associated service in Subcategory & Category stats
    const catList = await ok('/admin/categories?search=Laundry', { headers: adminHeaders() });
    assert.equal(catList.categories[0].sellerServicesCount, 1);
    const linked = await ok(`/admin/subcategories/${state.washingId}/services`, { headers: adminHeaders() });
    assert.equal(linked.services.length, 1);
    assert.equal(linked.services[0].itemName, "Men's Shirt");

    // Appears in customer storefront & can be booked into an Order
    const shopsRes = await ok(`/customer/shops?addressId=${state.addressId}`, { token: state.customerToken });
    assert.ok(shopsRes.shops.some((s) => s.id === state.shopAId && s.categories.includes('Laundry')));

    const custCatalog = await ok(`/customer/catalog?shopId=${state.shopAId}`, { token: state.customerToken });
    const shirt = custCatalog.services.find((s) => s.id === state.shirtServiceId);
    assert.ok(shirt);
    assert.equal(shirt.subcategoryName, 'Washing');
    assert.equal(shirt.price, 40);

    const booked = await ok('/customer/orders', {
      token: state.customerToken,
      body: {
        addressId: state.addressId,
        shopId: state.shopAId,
        items: [{ id: state.shirtServiceId, qty: 2 }],
        payment: 'cod',
        pickupDay: addDays(dayKey(), 1),
        slot: '10-12',
      },
    });
    assert.equal(booked.order.service, 'Laundry');
    assert.equal(booked.order.items[0].name, "Men's Shirt");
    state.orderCode = booked.order.code;
  });

  it('Scenario 11: Seller B cannot modify Seller A service via API', async () => {
    const forbidden = await call(`/seller/services/${state.shirtServiceId}`, {
      method: 'PUT',
      token: state.sellerBToken,
      body: { itemName: 'Tampered', price: 1 },
    });
    assert.equal(forbidden.status, 403);
  });

  it('Scenario 8, 9, 10: Admin deactivations hide unavailable selections, block hard delete, yet preserve existing services & bookings', async () => {
    // Scenario 8: Deactivate Dry Cleaning subcategory
    await ok(`/admin/subcategories/${state.dryCleaningId}/status`, {
      method: 'PATCH',
      headers: adminHeaders(),
      body: { status: 'inactive' },
    });

    const subsAfter = await ok(`/seller/subcategories/${state.laundryId}`, { token: state.sellerAToken });
    assert.deepEqual(
      subsAfter.subcategories.map((s) => s.name),
      ['Washing'],
    );
    const assignInactiveSub = await call('/seller/services', {
      token: state.sellerAToken,
      body: {
        categoryId: state.laundryId,
        subcategoryId: state.dryCleaningId,
        itemName: 'Blazer',
        price: 150,
      },
    });
    assert.equal(assignInactiveSub.status, 400);

    // Deactivate Shoe category? First check Hard Delete protection on Laundry & Washing
    const delCat = await call(`/admin/categories/${state.laundryId}`, {
      method: 'DELETE',
      headers: adminHeaders(),
    });
    assert.equal(delCat.status, 409);

    const delSub = await call(`/admin/subcategories/${state.washingId}`, {
      method: 'DELETE',
      headers: adminHeaders(),
    });
    assert.equal(delSub.status, 409);

    // Scenario 9: Deactivate parent Laundry category
    await ok(`/admin/categories/${state.laundryId}/status`, {
      method: 'PATCH',
      headers: adminHeaders(),
      body: { status: 'inactive' },
    });

    const catsForSeller = await ok('/seller/categories', { token: state.sellerAToken });
    assert.deepEqual(
      catsForSeller.categories.map((c) => c.name),
      ['Shoe & Bag Care'],
    );
    const subsForDeactivatedParent = await ok(`/seller/subcategories/${state.laundryId}`, {
      token: state.sellerAToken,
    });
    assert.equal(subsForDeactivatedParent.categoryActive, false);
    assert.deepEqual(subsForDeactivatedParent.subcategories, []);

    const createUnderInactiveParent = await call('/seller/services', {
      token: state.sellerAToken,
      body: {
        categoryId: state.laundryId,
        subcategoryId: state.washingId,
        itemName: 'Kurta',
        price: 55,
      },
    });
    assert.equal(createUnderInactiveParent.status, 400);

    // Scenario 10: Existing service & existing order remain intact, and editing price keeps historical mapping
    const updated = await ok(`/seller/services/${state.shirtServiceId}`, {
      method: 'PUT',
      token: state.sellerAToken,
      body: {
        categoryId: state.laundryId,
        subcategoryId: state.washingId,
        itemName: "Men's Formal Shirt",
        price: 50,
      },
    });
    assert.equal(updated.service.itemName, "Men's Formal Shirt");
    assert.equal(updated.service.price, 50);
    assert.equal(updated.service.categoryStatus, 'inactive');

    // Rename category & subcategory in Admin and verify historical Order snapshot stays intact
    await ok(`/admin/categories/${state.laundryId}`, {
      method: 'PUT',
      headers: adminHeaders(),
      body: { name: 'Garment Care', slug: 'garment-care', status: 'inactive' },
    });
    const orderRes = await ok(`/customer/orders/${state.orderCode}`, { token: state.customerToken });
    assert.equal(orderRes.order.service, 'Laundry');
    assert.equal(orderRes.order.items[0].name, "Men's Shirt");

    // Seller cannot switch a service onto an inactive category/subcategory when changing assignment
    await ok(`/admin/categories/${state.shoeCatId}/status`, {
      method: 'PATCH',
      headers: adminHeaders(),
      body: { status: 'inactive' },
    });
    const switchToInactive = await call(`/seller/services/${state.shirtServiceId}`, {
      method: 'PUT',
      token: state.sellerAToken,
      body: { categoryId: state.shoeCatId, subcategoryId: state.sneakerSubId },
    });
    assert.equal(switchToInactive.status, 400);
  });

  it('Legacy migration safely maps unambiguous categories preserving original IDs and keeps unmatched items intact', async () => {
    const legacyUniqueId = new mongoose.Types.ObjectId();
    const legacyUnmatchedId = new mongoose.Types.ObjectId();

    const legacyShop = await Shop.create({
      phone: '9888800099',
      ownerName: 'Legacy Owner',
      name: 'Heritage Cleaners',
      address: '5 Old Market',
      location: PIN,
      status: 'approved',
      open: true,
      categories: [
        {
          name: 'Washing',
          type: 'wash-iron',
          items: [{ _id: legacyUniqueId, name: 'Trousers', pricingModel: 'piece', price: 60, available: true }],
        },
        {
          name: 'Carpet & Drapes',
          type: 'premium',
          items: [{ _id: legacyUnmatchedId, name: 'Silk Curtain', pricingModel: 'piece', price: 300, available: true }],
        },
      ],
    });

    const result = await migrateLegacyShopServices({ dryRun: false });
    assert.equal(result.migratedCount, 1);
    assert.equal(result.needsReviewCount, 1);
    assert.equal(result.needsReview[0].legacyCategoryName, 'Carpet & Drapes');

    const migratedDoc = await SellerService.findById(legacyUniqueId);
    assert.ok(migratedDoc, 'Original legacy item ObjectId should be preserved');
    assert.equal(String(migratedDoc.sellerId), legacyShop.id);
    assert.equal(String(migratedDoc.subcategoryId), state.washingId);
    assert.equal(migratedDoc.itemName, 'Trousers');
    assert.equal(migratedDoc.price, 60);

    // Re-running migration is idempotent and does not duplicate
    const secondRun = await migrateLegacyShopServices({ dryRun: false });
    assert.equal(secondRun.migratedCount, 0);
    assert.equal(secondRun.alreadyMigrated, 1);
  });
});
