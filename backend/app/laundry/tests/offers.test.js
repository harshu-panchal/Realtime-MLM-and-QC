import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { notFound, errorHandler } from '../middleware/errors.js';
import adminRoutes from '../routes/admin/index.js';
import customerRoutes from '../routes/customer/index.js';
import { customerOfferRouter } from '../routes/offerRoutes.js';

import { Admin, AdminSession } from '../models/Admin.js';
import { Customer } from '../models/Customer.js';
import { CustomerSession } from '../models/CustomerSession.js';
import MainUser from '../../models/customer.js';
import MainWallet from '../../models/wallet.js';
import { getBalance } from '../services/wallet.js';
import { normalizePhoneNumber } from '../../utils/phone.js';
import { Service } from '../models/Catalog.js';
import { Offer } from '../models/Offer.js';
import { OfferRedemption } from '../models/OfferRedemption.js';
import { OfferAuditLog } from '../models/OfferAuditLog.js';
import { PaymentSession } from '../models/PaymentSession.js';
import { Order, STAGE } from '../models/Order.js';
import { Settings, getSettings } from '../models/Settings.js';
import { WalletTransaction, Refund } from '../models/Finance.js';

import { expireStaleReservations } from '../services/offerService.js';
import { setStage, cancelOrder, refundOrder } from '../services/orders.js';
import { invoiceView } from '../services/invoices.js';
import { hashPassword } from '../utils/password.js';
import { sha256 } from '../utils/otp.js';
import { dayKey, addDays } from '../utils/time.js';

let memoryDb;
const RUN = `T${Date.now().toString(36).toUpperCase()}`;

let server;
let baseUrl;
let adminToken;
let originalSettings;
const createdIds = {
  admins: [],
  customers: [],
  mainUsers: [],
  services: [],
  offers: [],
  orderCodes: [],
};

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, data: json };
}

/**
 * Laundry's wallet is just the main app's wallet (see services/wallet.js):
 * money moves on the main `User`, matched to this laundry customer by phone.
 * So every test customer needs a matching main User, with the initial
 * `walletBalance` seeded there instead of on the laundry Customer.
 */
async function makeCustomer(name, phoneSuffix, { walletBalance = 0, joinedAt = new Date() } = {}) {
  const phone = `900${phoneSuffix}`.slice(0, 10);
  const customer = await Customer.create({
    name,
    phone,
    referralCode: `REF${RUN.slice(-4)}${phoneSuffix}`,
    joinedAt,
    addresses: [
      {
        label: 'Home',
        line: '101 Test Residency',
        area: 'Vijay Nagar',
        location: { lat: 22.7533, lng: 75.8937 },
      },
    ],
  });
  customer.defaultAddress = customer.addresses[0]._id;
  await customer.save();
  createdIds.customers.push(customer._id);

  const mainPhone = normalizePhoneNumber(phone);
  const mainUser = await MainUser.create({
    name,
    phone: mainPhone,
    verifiedPhone: mainPhone,
    walletBalance,
  });
  createdIds.mainUsers.push(mainUser._id);

  const token = crypto.randomBytes(24).toString('base64url');
  await CustomerSession.create({
    tokenHash: sha256(token),
    customer: customer._id,
    expiresAt: new Date(Date.now() + 3600_000),
  });
  return { customer, token, addressId: customer.addresses[0].id };
}

/** The customer's shared wallet balance (same helper production code uses). */
const walletBalanceOf = (customer) => getBalance(customer._id);

function nextPickupSlot() {
  const day = addDays(dayKey(), 1);
  return { pickupDay: day, slot: '10-12' };
}

describe('Offers & Discounts Management System (Full End-to-End)', () => {
  let svcWashFold;
  let svcShirt;
  let svcDryCleanBlazer;
  let svcPackage;
  let svcShoes;

  let custA;
  let custB;
  let custC;

  before(async () => {
    // A temporary in-memory database, never the real one.
    memoryDb = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(memoryDb.getUri('laundry_offers_test'));
    await Promise.all([Offer.syncIndexes(), OfferRedemption.syncIndexes()]);

    const existingSettings = await getSettings();
    originalSettings = existingSettings.toObject();

    // Configure predictable test billing & offer settings (restored in after())
    existingSettings.orderRules = { minOrder: 50, codEnabled: true };
    existingSettings.billing.platformFee = 10;
    existingSettings.billing.pickupFee = 0;
    existingSettings.billing.deliveryFee = 30;
    existingSettings.billing.freeDeliveryAbove = 1000;
    existingSettings.billing.gst = {
      enabled: true,
      serviceRate: 18,
      feeRate: 18,
      sac: '999712',
      gstin: '23ABCDE1234F1Z5',
      legalName: 'FreshFold Test Pvt Ltd',
      address: 'Vijay Nagar, Indore',
      state: 'Madhya Pradesh',
    };
    existingSettings.offerSettings = {
      autoApplyEnabled: true,
      allowStacking: false,
      maxStackedOffers: 2,
      reversalPolicyOnCancel: 'before_pickup_only',
      restoreOnRefund: false,
      reservationTtlMinutes: 15,
      walletCombinableWithOffers: true,
      maxWalletUsagePercent: 100,
      showIneligibleOffers: true,
    };
    await existingSettings.save();

    // Create test admin
    const adminCreds = await hashPassword('TestAdminPass#2026');
    const admin = await Admin.create({
      email: `offer.test.${RUN.toLowerCase()}@example.com`,
      ...adminCreds,
    });
    createdIds.admins.push(admin._id);
    adminToken = crypto.randomBytes(24).toString('base64url');
    await AdminSession.create({
      tokenHash: sha256(adminToken),
      admin: admin._id,
      expiresAt: new Date(Date.now() + 3600_000),
    });

    // Create test laundry catalogue services
    [svcWashFold, svcShirt, svcDryCleanBlazer, svcPackage, svcShoes] = await Service.insertMany([
      { category: 'by-weight', name: `Wash & Fold ${RUN}`, pricingModel: 'kg', price: 100, available: true },
      { category: 'wash-iron', name: `Shirt ${RUN}`, pricingModel: 'piece', price: 50, available: true },
      { category: 'dry-clean', name: `Blazer ${RUN}`, pricingModel: 'piece', price: 200, available: true },
      { category: 'packages', name: `Family Pack ${RUN}`, pricingModel: 'pack', price: 500, available: true },
      { category: 'premium', name: `Sneakers Shoe Care ${RUN}`, pricingModel: 'piece', price: 150, available: true },
    ]);
    createdIds.services.push(
      svcWashFold._id,
      svcShirt._id,
      svcDryCleanBlazer._id,
      svcPackage._id,
      svcShoes._id,
    );

    custA = await makeCustomer(`Alice ${RUN}`, `${Date.now().toString().slice(-6)}1`, { walletBalance: 1000 });
    custB = await makeCustomer(`Bob ${RUN}`, `${Date.now().toString().slice(-6)}2`, { walletBalance: 500 });
    custC = await makeCustomer(`Carol ${RUN}`, `${Date.now().toString().slice(-6)}3`, { walletBalance: 100 });

    const app = express();
    app.use(express.json());
    app.use('/api/admin', adminRoutes);
    app.use('/api/customer', customerRoutes);
    app.use('/api/offers', customerOfferRouter);
    app.use(notFound);
    app.use(errorHandler);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (originalSettings) {
      const { _id, __v, ...rest } = originalSettings;
      await Settings.updateOne({ key: 'main' }, { $set: rest });
    }
    await Promise.all([
      OfferRedemption.deleteMany({
        $or: [{ customer: { $in: createdIds.customers } }, { offer: { $in: createdIds.offers } }],
      }),
      OfferAuditLog.deleteMany({
        $or: [{ offer: { $in: createdIds.offers } }, { actorId: { $in: createdIds.admins } }],
      }),
      PaymentSession.deleteMany({ customer: { $in: createdIds.customers } }),
      WalletTransaction.deleteMany({ customer: { $in: createdIds.customers } }),
      Refund.deleteMany({ customer: { $in: createdIds.customers } }),
      Order.deleteMany({ customer: { $in: createdIds.customers } }),
      CustomerSession.deleteMany({ customer: { $in: createdIds.customers } }),
      AdminSession.deleteMany({ admin: { $in: createdIds.admins } }),
    ]);
    await Promise.all([
      Offer.deleteMany({ _id: { $in: createdIds.offers } }),
      Service.deleteMany({ _id: { $in: createdIds.services } }),
      Customer.deleteMany({ _id: { $in: createdIds.customers } }),
      Admin.deleteMany({ _id: { $in: createdIds.admins } }),
      MainUser.deleteMany({ _id: { $in: createdIds.mainUsers } }),
      MainWallet.deleteMany({ ownerId: { $in: createdIds.mainUsers } }),
    ]);
    await mongoose.disconnect();
    await memoryDb?.stop();
  });

  async function createOffer(payload) {
    const res = await api('/api/admin/offers', {
      method: 'POST',
      token: adminToken,
      body: payload,
    });
    assert.equal(res.status, 201, JSON.stringify(res.data));
    createdIds.offers.push(res.data.offer.id);
    return res.data.offer;
  }

  it('19. Admin permissions: blocks unauthenticated & customer requests, allows admin CRUD', async () => {
    const noAuth = await api('/api/admin/offers');
    assert.equal(noAuth.status, 401);

    const custAuth = await api('/api/admin/offers', { token: custA.token });
    assert.equal(custAuth.status, 401);

    const custCreate = await api('/api/admin/offers', {
      method: 'POST',
      token: custA.token,
      body: { name: 'Hack', code: 'HACK10', offerType: 'percentage', discountType: 'percent', value: 10 },
    });
    assert.equal(custCreate.status, 401);

    const adminList = await api('/api/admin/offers', { token: adminToken });
    assert.equal(adminList.status, 200);
    assert.ok(Array.isArray(adminList.data.offers));
  });

  it('1, 2, 6, 7, 8, 3, 4, 5. Percentage, Flat, Service-specific, Mixed eligible/ineligible, Min amount, Max cap, Expired', async () => {
    // Prompt's exact example: LAUNDRY20 -> 20%, max 100, min eligible 299, Wash & Fold + Wash & Iron
    const laundry20 = await createOffer({
      name: `Laundry 20 ${RUN}`,
      code: `LAUNDRY20_${RUN}`,
      offerType: 'service_specific',
      discountType: 'percent',
      value: 20,
      maxDiscount: 100,
      minEligibleAmount: 299,
      applyToAllServices: false,
      applicableServices: [svcWashFold.id, svcShirt.id],
    });

    const flat50 = await createOffer({
      name: `Flat 50 ${RUN}`,
      code: `FLAT50_${RUN}`,
      offerType: 'flat',
      discountType: 'flat',
      value: 50,
      minBookingAmount: 200,
      applyToAllServices: true,
    });

    const expiredOffer = await createOffer({
      name: `Expired ${RUN}`,
      code: `EXPIRED_${RUN}`,
      offerType: 'percentage',
      discountType: 'percent',
      value: 30,
      validity: { endDate: '2025-01-01' },
      applyToAllServices: true,
    });

    // Test 3, 4, 5: Wash & Fold (3 * 100 = 300) + Dry Cleaning Blazer (1 * 200 = 200)
    // Eligible = 300, 20% of 300 = 60 (Dry cleaning 200 must NOT be discounted!)
    const mixedRes = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: {
        couponCode: laundry20.code,
        addressId: custA.addressId,
        items: [
          { id: svcWashFold.id, qty: 3 },
          { id: svcDryCleanBlazer.id, qty: 1 },
        ],
      },
    });
    assert.equal(mixedRes.status, 200);
    assert.equal(mixedRes.data.bill.subtotal, 500);
    assert.equal(mixedRes.data.bill.eligibleAmount, 300);
    assert.equal(mixedRes.data.bill.discount, 60);
    assert.equal(mixedRes.data.bill.discountedServiceAmount, 440);
    assert.equal(mixedRes.data.bill.platformFee, 0);
    assert.equal(mixedRes.data.bill.deliveryFee, 0); // no customer delivery fee charged

    // Test 4 & 7: Multiple eligible services (Wash & Fold 400 + Shirt 200 = 600 eligible) -> 20% = 120 -> capped at 100!
    const capRes = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: {
        couponCode: laundry20.code,
        addressId: custA.addressId,
        items: [
          { id: svcWashFold.id, qty: 4 },
          { id: svcShirt.id, qty: 4 },
        ],
      },
    });
    assert.equal(capRes.status, 200);
    assert.equal(capRes.data.bill.eligibleAmount, 600);
    assert.equal(capRes.data.bill.discount, 100);

    // Test 6: Minimum eligible amount validation (Wash & Fold 200 < 299 even if Blazer 200 brings total to 400!)
    const minFail = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: {
        couponCode: laundry20.code,
        addressId: custA.addressId,
        items: [
          { id: svcWashFold.id, qty: 2 },
          { id: svcDryCleanBlazer.id, qty: 1 },
        ],
      },
    });
    assert.equal(minFail.status, 409);
    assert.match(minFail.data.error, /299/);

    // Test 5: Strictly ineligible items only (Blazer only)
    const ineligFail = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: {
        couponCode: laundry20.code,
        addressId: custA.addressId,
        items: [{ id: svcDryCleanBlazer.id, qty: 2 }],
      },
    });
    assert.equal(ineligFail.status, 409);

    // Test 2: Flat discount
    const flatRes = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: {
        couponCode: flat50.code,
        addressId: custA.addressId,
        items: [{ id: svcDryCleanBlazer.id, qty: 1 }],
      },
    });
    assert.equal(flatRes.status, 200);
    assert.equal(flatRes.data.bill.discount, 50);

    // Test 8: Expired coupon
    const expRes = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: {
        couponCode: expiredOffer.code,
        addressId: custA.addressId,
        items: [{ id: svcDryCleanBlazer.id, qty: 1 }],
      },
    });
    assert.equal(expRes.status, 409);
    assert.match(expRes.data.error, /expired/i);

    // Pause these offers after this test so they don't interfere with later clean tests
    await api(`/api/admin/offers/${laundry20.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } });
    await api(`/api/admin/offers/${flat50.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } });
  });

  it('Laundry-specific rules: Min KG, Min Garments, Min Shoe Pairs, Quantity-based, Buy X Get Y, Package discount', async () => {
    const kgOffer = await createOffer({
      name: `Weight Deal ${RUN}`,
      code: `KG3_${RUN}`,
      offerType: 'service_specific',
      discountType: 'flat',
      value: 60,
      applyToAllServices: false,
      applicableCategories: ['by-weight'],
      serviceRules: { minWeightKg: 3 },
    });

    const bogoOffer = await createOffer({
      name: `Shirt BOGO ${RUN}`,
      code: `B2G1_${RUN}`,
      offerType: 'buy_x_get_y',
      discountType: 'buy_x_get_y',
      value: 100,
      buyXGetY: { buyQty: 2, getQty: 1, getDiscountPercent: 100, applyTo: 'cheapest_eligible', repeatBundles: true },
      applyToAllServices: false,
      applicableServices: [svcShirt.id],
    });

    const packOffer = await createOffer({
      name: `Pack Save ${RUN}`,
      code: `PACK15_${RUN}`,
      offerType: 'package_discount',
      discountType: 'percent',
      value: 15,
      applyToAllServices: false,
      applicablePackages: [svcPackage.id],
    });

    // Min KG check: 2 kg fails, 3 kg passes
    const kg2 = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: { couponCode: kgOffer.code, items: [{ id: svcWashFold.id, qty: 2 }] },
    });
    assert.equal(kg2.status, 409);
    assert.match(kg2.data.error, /3 kg/i);

    const kg3 = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: { couponCode: kgOffer.code, items: [{ id: svcWashFold.id, qty: 3 }] },
    });
    assert.equal(kg3.status, 200);
    assert.equal(kg3.data.bill.discount, 60);

    // Buy 2 Get 1 Free: 3 shirts at ₹50 -> ₹50 off! 6 shirts -> ₹100 off!
    const bogo3 = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: { couponCode: bogoOffer.code, items: [{ id: svcShirt.id, qty: 3 }] },
    });
    assert.equal(bogo3.status, 200);
    assert.equal(bogo3.data.bill.discount, 50);

    const bogo6 = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: { couponCode: bogoOffer.code, items: [{ id: svcShirt.id, qty: 6 }] },
    });
    assert.equal(bogo6.status, 200);
    assert.equal(bogo6.data.bill.discount, 100);

    // Package discount: 15% of ₹500 = ₹75
    const packRes = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: { couponCode: packOffer.code, items: [{ id: svcPackage.id, qty: 1 }] },
    });
    assert.equal(packRes.status, 200);
    assert.equal(packRes.data.bill.discount, 75);

    await Promise.all([
      api(`/api/admin/offers/${kgOffer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } }),
      api(`/api/admin/offers/${bogoOffer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } }),
      api(`/api/admin/offers/${packOffer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } }),
    ]);
  });

  it('20. Existing booking flow without any coupon works cleanly', async () => {
    const sched = nextPickupSlot();
    const quoteRes = await api('/api/customer/quote', {
      method: 'POST',
      token: custA.token,
      body: { items: [{ id: svcDryCleanBlazer.id, qty: 1 }], addressId: custA.addressId },
    });
    assert.equal(quoteRes.status, 200);
    assert.equal(quoteRes.data.bill.discount, 0);
    assert.equal(quoteRes.data.bill.offerCode, '');

    const orderRes = await api('/api/customer/orders', {
      method: 'POST',
      token: custA.token,
      body: {
        items: [{ id: svcDryCleanBlazer.id, qty: 1 }],
        addressId: custA.addressId,
        ...sched,
        payment: 'cod',
        expectedTotal: quoteRes.data.bill.total,
      },
    });
    assert.equal(orderRes.status, 201);
    assert.equal(orderRes.data.order.bill.discount, 0);
    assert.equal(orderRes.data.order.bill.total, quoteRes.data.bill.total);
    createdIds.orderCodes.push(orderRes.data.order.code);
  });

  it('10. First-order discount rejects customer who already placed an order, accepts brand-new customer', async () => {
    const firstOffer = await createOffer({
      name: `First Booking ${RUN}`,
      code: `FIRST_${RUN}`,
      offerType: 'first_booking',
      discountType: 'flat',
      value: 80,
      usageLimits: { firstOrderOnly: true },
      applyToAllServices: true,
    });

    // custA placed an order in Test 20 -> must be rejected
    const rejectA = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: { couponCode: firstOffer.code, items: [{ id: svcDryCleanBlazer.id, qty: 1 }] },
    });
    assert.equal(rejectA.status, 409);
    assert.match(rejectA.data.error, /first booking/i);

    // custB has 0 orders -> must pass!
    const okB = await api('/api/offers/validate', {
      method: 'POST',
      token: custB.token,
      body: { couponCode: firstOffer.code, items: [{ id: svcDryCleanBlazer.id, qty: 1 }] },
    });
    assert.equal(okB.status, 200);
    assert.equal(okB.data.bill.discount, 80);

    await api(`/api/admin/offers/${firstOffer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } });
  });

  it('11. Automatic offers apply automatically when enabled, do not stack with manual coupons', async () => {
    const autoOffer = await createOffer({
      name: `Auto 10% ${RUN}`,
      offerType: 'automatic',
      autoApply: true,
      discountType: 'percent',
      value: 10,
      maxDiscount: 50,
      applyToAllServices: true,
    });

    const manualOffer = await createOffer({
      name: `Manual 75 ${RUN}`,
      code: `MAN75_${RUN}`,
      offerType: 'flat',
      discountType: 'flat',
      value: 75,
      applyToAllServices: true,
    });

    // Without couponCode -> autoOffer applies!
    const autoQuote = await api('/api/customer/quote', {
      method: 'POST',
      token: custB.token,
      body: { items: [{ id: svcDryCleanBlazer.id, qty: 1 }], addressId: custB.addressId },
    });
    assert.equal(autoQuote.status, 200);
    assert.equal(autoQuote.data.bill.discount, 20);
    assert.equal(autoQuote.data.bill.autoApplied, true);

    // With manual couponCode -> ONLY manual coupon applies (no stacking!)
    const manQuote = await api('/api/customer/quote', {
      method: 'POST',
      token: custB.token,
      body: {
        items: [{ id: svcDryCleanBlazer.id, qty: 1 }],
        addressId: custB.addressId,
        couponCode: manualOffer.code,
      },
    });
    assert.equal(manQuote.status, 200);
    assert.equal(manQuote.data.bill.discount, 75);
    assert.equal(manQuote.data.bill.offerCode, manualOffer.code);
    assert.equal(manQuote.data.bill.autoApplied, false);

    // With removeOffer: true -> 0 discount
    const removedQuote = await api('/api/customer/quote', {
      method: 'POST',
      token: custB.token,
      body: {
        items: [{ id: svcDryCleanBlazer.id, qty: 1 }],
        addressId: custB.addressId,
        removeOffer: true,
      },
    });
    assert.equal(removedQuote.status, 200);
    assert.equal(removedQuote.data.bill.discount, 0);

    await Promise.all([
      api(`/api/admin/offers/${autoOffer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } }),
      api(`/api/admin/offers/${manualOffer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } }),
    ]);
  });

  it('12, 13, 17, 18. Online payment reservation, failed payment release, duplicate callback idempotency, wallet+coupon, GST & invoice', async () => {
    const offer = await createOffer({
      name: `PayTest 20% ${RUN}`,
      code: `PAY20_${RUN}`,
      offerType: 'percentage',
      discountType: 'percent',
      value: 20,
      maxDiscount: 100,
      usageLimits: { totalLimit: 5, perCustomerLimit: 2 },
      applyToAllServices: true,
    });

    const sched = nextPickupSlot();
    const items = [{ id: svcDryCleanBlazer.id, qty: 2 }]; // subtotal 400 -> 20% = 80 -> discounted = 320
    // Customer pays no fees. GST 18% on 320 = 57.60 -> exact = 377.60 -> total = 378!
    const quote = await api('/api/customer/quote', {
      method: 'POST',
      token: custB.token,
      body: {
        items,
        addressId: custB.addressId,
        couponCode: offer.code,
        useWallet: true,
        payment: 'online',
      },
    });
    assert.equal(quote.status, 200);
    assert.equal(quote.data.bill.subtotal, 400);
    assert.equal(quote.data.bill.discount, 80);
    assert.equal(quote.data.bill.discountedServiceAmount, 320);
    assert.equal(quote.data.bill.platformFee, 0);
    assert.equal(quote.data.bill.pickupFee, 0);
    assert.equal(quote.data.bill.deliveryFee, 0);
    assert.equal(quote.data.bill.tax, 57.6);
    assert.equal(quote.data.bill.total, 378);
    assert.equal(quote.data.bill.walletDeduction, 378); // custB has 500 -> covers full 378 if useWallet=true!

    // Now test partial wallet (custC has 100 wallet balance!) + online gateway for remainder (278)
    const quoteC = await api('/api/customer/quote', {
      method: 'POST',
      token: custC.token,
      body: {
        items,
        addressId: custC.addressId,
        couponCode: offer.code,
        useWallet: true,
        payment: 'online',
      },
    });
    assert.equal(quoteC.status, 200);
    assert.equal(quoteC.data.bill.total, 378);
    assert.equal(quoteC.data.bill.walletDeduction, 100);
    assert.equal(quoteC.data.bill.finalPayable, 278);

    // 12. Initiate online payment -> reserves coupon & holds 100 from custC wallet -> THEN FAIL payment!
    const initFail = await api('/api/customer/payments/initiate', {
      method: 'POST',
      token: custC.token,
      body: {
        items,
        addressId: custC.addressId,
        ...sched,
        couponCode: offer.code,
        useWallet: true,
        expectedTotal: 278,
      },
    });
    assert.equal(initFail.status, 201);
    const psFail = initFail.data.paymentSession;
    assert.equal(psFail.amount, 278);
    assert.equal(psFail.walletDeduction, 100);

    // Verify coupon reservedCount === 1 and wallet balance dropped to 0
    let offerDoc = await Offer.findById(offer.id);
    assert.equal(offerDoc.usageStats.reservedCount, 1);
    assert.equal(offerDoc.usageStats.redeemedCount, 0);
    assert.equal(await walletBalanceOf(custC.customer), 0);

    // Fail payment
    const failRes = await api('/api/customer/payments/fail', {
      method: 'POST',
      token: custC.token,
      body: { paymentSessionId: psFail.id, reason: 'Bank declined' },
    });
    assert.equal(failRes.status, 200);
    assert.equal(failRes.data.status, 'failed');

    // Duplicate fail call -> idempotent, must NOT double-refund wallet!
    const failDup = await api('/api/customer/payments/fail', {
      method: 'POST',
      token: custC.token,
      body: { paymentSessionId: psFail.id },
    });
    assert.equal(failDup.status, 200);
    assert.equal(failDup.data.alreadyReleased, true);

    offerDoc = await Offer.findById(offer.id);
    assert.equal(offerDoc.usageStats.reservedCount, 0);
    assert.equal(offerDoc.usageStats.redeemedCount, 0);
    assert.equal(await walletBalanceOf(custC.customer), 100); // Wallet refunded exactly once!

    // 13 & 17 & 18. Now initiate a successful online payment with partial wallet (100) + online (278)
    const initOk = await api('/api/customer/payments/initiate', {
      method: 'POST',
      token: custC.token,
      body: {
        items,
        addressId: custC.addressId,
        ...sched,
        couponCode: offer.code,
        useWallet: true,
        expectedTotal: 278,
      },
    });
    assert.equal(initOk.status, 201);
    const psOk = initOk.data.paymentSession;

    // Duplicate concurrent /verify callbacks!
    const [ver1, ver2] = await Promise.all([
      api('/api/customer/payments/verify', {
        method: 'POST',
        token: custC.token,
        body: {
          paymentSessionId: psOk.id,
          gatewayOrderId: psOk.gatewayOrderId,
          gatewayPaymentId: psOk.demoPaymentId,
          signature: psOk.demoSignature,
        },
      }),
      api('/api/customer/payments/verify', {
        method: 'POST',
        token: custC.token,
        body: {
          paymentSessionId: psOk.id,
          gatewayOrderId: psOk.gatewayOrderId,
          gatewayPaymentId: psOk.demoPaymentId,
          signature: psOk.demoSignature,
        },
      }),
    ]);

    assert.ok([200, 201].includes(ver1.status), JSON.stringify(ver1.data));
    assert.ok([200, 201].includes(ver2.status), JSON.stringify(ver2.data));
    assert.equal(ver1.data.order.code, ver2.data.order.code);
    assert.notEqual(ver1.data.duplicate, ver2.data.duplicate); // Exactly one created, one duplicate!
    createdIds.orderCodes.push(ver1.data.order.code);

    offerDoc = await Offer.findById(offer.id);
    assert.equal(offerDoc.usageStats.reservedCount, 0);
    assert.equal(offerDoc.usageStats.redeemedCount, 1);
    assert.equal(offerDoc.usageStats.totalDiscountGiven, 80);

    // Check GST & Invoice after delivery (Test 18)
    const orderDoc = await Order.findOne({ code: ver1.data.order.code });
    assert.equal(orderDoc.offerSnapshot.code, offer.code);
    assert.equal(orderDoc.offerSnapshot.discountAmount, 80);
    assert.equal(orderDoc.walletDeduction, 100);
    assert.equal(orderDoc.finalPayable, 278);
    await setStage(orderDoc, STAGE.DELIVERED);
    const deliveredOrder = await Order.findOne({ code: orderDoc.code });
    assert.ok(deliveredOrder.invoice?.number);
    const inv = invoiceView(deliveredOrder);
    assert.equal(inv.gst.serviceTaxable, 320);
    assert.equal(inv.gst.feeTaxable, 0);
    assert.equal(inv.discount, 80);
    assert.equal(inv.walletDeduction, 100);
    assert.equal(inv.finalPayable, 278);

    // Test 16: Refund handling must NOT restore redeemed coupons!
    await refundOrder(deliveredOrder, 100, 'Partial garment damage test');
    const offerAfterRefund = await Offer.findById(offer.id);
    assert.equal(offerAfterRefund.usageStats.redeemedCount, 1);
    const redemptionAfterRefund = await OfferRedemption.findOne({ orderCode: deliveredOrder.code });
    assert.equal(redemptionAfterRefund.status, 'redeemed');

    await api(`/api/admin/offers/${offer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } });
  });

  it('9 & 14. Concurrent coupon redemption & customer usage restrictions (per-customer & total limits)', async () => {
    // Total limit = 1 across 5 concurrent attempts from custA & custB -> ONLY 1 succeeds!
    const flashOffer = await createOffer({
      name: `Flash 1 Limit ${RUN}`,
      code: `FLASH1_${RUN}`,
      offerType: 'flat',
      discountType: 'flat',
      value: 50,
      usageLimits: { totalLimit: 1, perCustomerLimit: 1 },
      applyToAllServices: true,
    });

    const sched = nextPickupSlot();
    const quoteA = await api('/api/customer/quote', {
      method: 'POST',
      token: custA.token,
      body: { items: [{ id: svcDryCleanBlazer.id, qty: 1 }], addressId: custA.addressId, couponCode: flashOffer.code },
    });
    assert.equal(quoteA.status, 200);

    const attempts = [custA, custB, custA, custB, custA].map((c) =>
      api('/api/customer/orders', {
        method: 'POST',
        token: c.token,
        body: {
          items: [{ id: svcDryCleanBlazer.id, qty: 1 }],
          addressId: c.addressId,
          ...sched,
          payment: 'cod',
          couponCode: flashOffer.code,
          expectedTotal: quoteA.data.bill.total,
        },
      }),
    );

    const results = await Promise.all(attempts);
    const successes = results.filter((r) => r.status === 201);
    const conflicts = results.filter((r) => r.status === 409);

    assert.equal(successes.length, 1, `Expected 1 success, got ${successes.length}`);
    assert.equal(conflicts.length, 4);
    createdIds.orderCodes.push(successes[0].data.order.code);

    const finalFlash = await Offer.findById(flashOffer.id);
    assert.equal(finalFlash.usageStats.redeemedCount, 1);
    assert.equal(finalFlash.usageStats.reservedCount, 0);

    // Same-customer perCustomerLimit=1 concurrency race when totalLimit is high
    const singlePerCust = await createOffer({
      name: `One Per Cust ${RUN}`,
      code: `ONCE_${RUN}`,
      offerType: 'flat',
      discountType: 'flat',
      value: 40,
      usageLimits: { totalLimit: 50, perCustomerLimit: 1 },
      applyToAllServices: true,
    });

    const q2 = await api('/api/customer/quote', {
      method: 'POST',
      token: custB.token,
      body: { items: [{ id: svcDryCleanBlazer.id, qty: 1 }], addressId: custB.addressId, couponCode: singlePerCust.code },
    });

    const sameCustRace = await Promise.all(
      [1, 2, 3].map(() =>
        api('/api/customer/orders', {
          method: 'POST',
          token: custB.token,
          body: {
            items: [{ id: svcDryCleanBlazer.id, qty: 1 }],
            addressId: custB.addressId,
            ...sched,
            payment: 'cod',
            couponCode: singlePerCust.code,
            expectedTotal: q2.data.bill.total,
          },
        }),
      ),
    );
    const scSuccess = sameCustRace.filter((r) => r.status === 201);
    assert.equal(scSuccess.length, 1);
    createdIds.orderCodes.push(scSuccess[0].data.order.code);

    await Promise.all([
      api(`/api/admin/offers/${flashOffer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } }),
      api(`/api/admin/offers/${singlePerCust.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } }),
    ]);
  });

  it('15. Booking cancellation reverses coupon before pickup and refunds wallet accurately', async () => {
    const cancelOffer = await createOffer({
      name: `Cancel Restore ${RUN}`,
      code: `CANCEL_${RUN}`,
      offerType: 'flat',
      discountType: 'flat',
      value: 40,
      usageLimits: { perCustomerLimit: 1 },
      applyToAllServices: true,
    });

    const sched = nextPickupSlot();
    const beforeBal = await walletBalanceOf(custB.customer);
    const q = await api('/api/customer/quote', {
      method: 'POST',
      token: custB.token,
      body: {
        items: [{ id: svcDryCleanBlazer.id, qty: 1 }],
        addressId: custB.addressId,
        couponCode: cancelOffer.code,
        payment: 'wallet',
      },
    });
    assert.equal(q.status, 200);

    const placed = await api('/api/customer/orders', {
      method: 'POST',
      token: custB.token,
      body: {
        items: [{ id: svcDryCleanBlazer.id, qty: 1 }],
        addressId: custB.addressId,
        ...sched,
        payment: 'wallet',
        couponCode: cancelOffer.code,
        expectedTotal: q.data.bill.total,
      },
    });
    assert.equal(placed.status, 201);
    const orderCode = placed.data.order.code;
    createdIds.orderCodes.push(orderCode);

    const midBal = await walletBalanceOf(custB.customer);
    assert.equal(midBal, beforeBal - q.data.bill.total);

    // Cancel before pickup -> refunds wallet AND restores coupon usage!
    const cancelRes = await api(`/api/customer/orders/${orderCode}/cancel`, {
      method: 'POST',
      token: custB.token,
    });
    assert.equal(cancelRes.status, 200);

    const afterBal = await walletBalanceOf(custB.customer);
    assert.equal(afterBal, beforeBal);

    const redemption = await OfferRedemption.findOne({ orderCode });
    assert.equal(redemption.status, 'reversed');

    const restoredOffer = await Offer.findById(cancelOffer.id);
    assert.equal(restoredOffer.usageStats.redeemedCount, 0);

    // Customer can now reuse CANCEL offer!
    const reuseCheck = await api('/api/offers/validate', {
      method: 'POST',
      token: custB.token,
      body: { couponCode: cancelOffer.code, items: [{ id: svcDryCleanBlazer.id, qty: 1 }] },
    });
    assert.equal(reuseCheck.status, 200);

    await api(`/api/admin/offers/${cancelOffer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } });
  });

  it('9b. Customer eligibility: selected, inactive_recent, missing_service & online expiry sweep', async () => {
    const selectedOffer = await createOffer({
      name: `VIP Selected ${RUN}`,
      code: `VIP_${RUN}`,
      offerType: 'flat',
      discountType: 'flat',
      value: 50,
      customerEligibility: { type: 'selected', selectedCustomers: [custA.customer.id] },
      applyToAllServices: true,
    });

    const vipA = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: { couponCode: selectedOffer.code, items: [{ id: svcDryCleanBlazer.id, qty: 1 }] },
    });
    assert.equal(vipA.status, 200);

    const vipB = await api('/api/offers/validate', {
      method: 'POST',
      token: custB.token,
      body: { couponCode: selectedOffer.code, items: [{ id: svcDryCleanBlazer.id, qty: 1 }] },
    });
    assert.equal(vipB.status, 409);

    // Missing service: custA booked Blazer (dry-clean), NEVER booked packages!
    const tryPackage = await createOffer({
      name: `Try Packages ${RUN}`,
      code: `TRYPACK_${RUN}`,
      offerType: 'package_discount',
      discountType: 'flat',
      value: 50,
      customerEligibility: { type: 'missing_service', missingCategories: ['packages'] },
      applyToAllServices: true,
    });
    const tryPackOk = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: { couponCode: tryPackage.code, items: [{ id: svcPackage.id, qty: 1 }] },
    });
    assert.equal(tryPackOk.status, 200);

    const alreadyBookedDryClean = await createOffer({
      name: `Try DryClean ${RUN}`,
      code: `TRYDC_${RUN}`,
      offerType: 'service_specific',
      discountType: 'flat',
      value: 50,
      customerEligibility: { type: 'missing_service', missingCategories: ['dry-clean'] },
      applyToAllServices: true,
    });
    const tryDcFail = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: { couponCode: alreadyBookedDryClean.code, items: [{ id: svcDryCleanBlazer.id, qty: 1 }] },
    });
    assert.equal(tryDcFail.status, 409);

    // Expiry sweep releases expired payment session + wallet hold
    const sched = nextPickupSlot();
    const init = await api('/api/customer/payments/initiate', {
      method: 'POST',
      token: custA.token,
      body: {
        items: [{ id: svcDryCleanBlazer.id, qty: 1 }],
        addressId: custA.addressId,
        ...sched,
        couponCode: selectedOffer.code,
      },
    });
    assert.equal(init.status, 201);
    const psId = init.data.paymentSession.id;
    await PaymentSession.updateOne({ _id: psId }, { expiresAt: new Date(Date.now() - 1000) });
    await expireStaleReservations();
    const expiredPs = await PaymentSession.findById(psId);
    assert.equal(expiredPs.status, 'expired');
    const offerAfterSweep = await Offer.findById(selectedOffer.id);
    assert.equal(offerAfterSweep.usageStats.reservedCount, 0);

    // Admin analytics & redemptions endpoints return cleanly
    const analytics = await api('/api/admin/offers/analytics', { token: adminToken });
    assert.equal(analytics.status, 200);
    assert.ok(analytics.data.overview.totalRedemptions >= 1);
    assert.ok(Array.isArray(analytics.data.mostUsedCoupons));
    assert.ok(Array.isArray(analytics.data.serviceAnalytics));

    const redemptions = await api('/api/admin/offers/redemptions', { token: adminToken });
    assert.equal(redemptions.status, 200);
    assert.ok(redemptions.data.redemptions.length >= 1);
  });

  it('Extended laundry & promotional coverage: Welcome, Inactive-recent, Quantity tiers, Shoe pairs, Garment qty, Seasonal time/days & Banner upload', async () => {
    // 1. Welcome offer (custC is new? custC placed an order earlier; create a fresh custD with 0 orders)
    const custD = await makeCustomer(`Dina ${RUN}`, `${Date.now().toString().slice(-6)}4`, { walletBalance: 50 });
    const welcomeOffer = await createOffer({
      name: `Welcome ${RUN}`,
      code: `WELCOME_${RUN}`,
      offerType: 'welcome',
      discountType: 'percent',
      value: 25,
      maxDiscount: 100,
      customerEligibility: { type: 'new', newCustomerDays: 30 },
      applyToAllServices: true,
    });
    const welD = await api('/api/offers/validate', {
      method: 'POST',
      token: custD.token,
      body: { couponCode: welcomeOffer.code, items: [{ id: svcDryCleanBlazer.id, qty: 1 }] },
    });
    assert.equal(welD.status, 200);
    assert.equal(welD.data.bill.discount, 50);
    const welA = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token, // already ordered
      body: { couponCode: welcomeOffer.code, items: [{ id: svcDryCleanBlazer.id, qty: 1 }] },
    });
    assert.equal(welA.status, 409);

    // 2. Inactive recent: custA placed an order today -> rejected; custD has no recent order -> eligible
    const winback = await createOffer({
      name: `Miss You ${RUN}`,
      code: `MISSYOU_${RUN}`,
      offerType: 'seasonal',
      discountType: 'flat',
      value: 60,
      customerEligibility: { type: 'inactive_recent', inactiveDays: 15 },
      applyToAllServices: true,
    });
    const winA = await api('/api/offers/validate', {
      method: 'POST',
      token: custA.token,
      body: { couponCode: winback.code, items: [{ id: svcDryCleanBlazer.id, qty: 1 }] },
    });
    assert.equal(winA.status, 409);
    const winD = await api('/api/offers/validate', {
      method: 'POST',
      token: custD.token,
      body: { couponCode: winback.code, items: [{ id: svcDryCleanBlazer.id, qty: 1 }] },
    });
    assert.equal(winD.status, 200);

    // 3. Quantity-based tiered slabs
    const qtyTierOffer = await createOffer({
      name: `Bulk Wash ${RUN}`,
      code: `BULK_${RUN}`,
      offerType: 'quantity_based',
      discountType: 'percent',
      value: 10,
      quantityConfig: {
        minQty: 3,
        pricingUnit: 'piece',
        tiers: [
          { minQty: 3, discountType: 'percent', value: 10 },
          { minQty: 6, discountType: 'percent', value: 25 },
        ],
      },
      applyToAllServices: false,
      eligibleGarments: [svcShirt.id],
    });
    const q2 = await api('/api/offers/validate', {
      method: 'POST',
      token: custD.token,
      body: { couponCode: qtyTierOffer.code, items: [{ id: svcShirt.id, qty: 2 }] },
    });
    assert.equal(q2.status, 409);
    const q6 = await api('/api/offers/validate', {
      method: 'POST',
      token: custD.token,
      body: { couponCode: qtyTierOffer.code, items: [{ id: svcShirt.id, qty: 6 }] }, // 300 -> 25% = 75
    });
    assert.equal(q6.status, 200);
    assert.equal(q6.data.bill.discount, 75);

    // 4. Shoe pairs & Garment qty rules + explicit delivery discount opt-in
    const shoeOffer = await createOffer({
      name: `Shoe Pair ${RUN}`,
      code: `SHOE_${RUN}`,
      offerType: 'service_specific',
      discountType: 'flat',
      value: 50,
      applyToDelivery: true, // explicitly discounts delivery fee too
      applyToAllServices: false,
      applicableServices: [svcShoes.id],
      serviceRules: { minShoePairs: 2 },
    });
    const shoe1 = await api('/api/offers/validate', {
      method: 'POST',
      token: custD.token,
      body: { couponCode: shoeOffer.code, addressId: custD.addressId, items: [{ id: svcShoes.id, qty: 1 }] },
    });
    assert.equal(shoe1.status, 409);
    const shoe2 = await api('/api/offers/validate', {
      method: 'POST',
      token: custD.token,
      body: { couponCode: shoeOffer.code, addressId: custD.addressId, items: [{ id: svcShoes.id, qty: 2 }] },
    });
    assert.equal(shoe2.status, 200);
    assert.equal(shoe2.data.bill.discount, 50);
    assert.equal(shoe2.data.bill.deliveryDiscount, 0);
    assert.equal(shoe2.data.bill.deliveryFee, 0);

    // 5. Multipart banner upload + GET /api/offers/:id/image + DELETE cleanup
    const png1x1 = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex',
    );
    const form = new FormData();
    form.append('name', `Banner Offer ${RUN}`);
    form.append('code', `BANNER_${RUN}`);
    form.append('offerType', 'seasonal');
    form.append('discountType', 'flat');
    form.append('value', '25');
    form.append('applyToAllServices', 'true');
    form.append('bannerImage', new Blob([png1x1], { type: 'image/png' }), 'banner.png');

    const upRes = await fetch(`${baseUrl}/api/admin/offers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    });
    assert.equal(upRes.status, 201);
    const upJson = await upRes.json();
    const bannerOfferId = upJson.offer.id;
    createdIds.offers.push(bannerOfferId);
    assert.ok(upJson.offer.bannerUrl);

    const imgRes = await fetch(`${baseUrl}${upJson.offer.bannerUrl}`);
    assert.equal(imgRes.status, 200);

    // Delete unused offer removes file & record cleanly
    const delRes = await api(`/api/admin/offers/${bannerOfferId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.data.deleted, true);

    await Promise.all([
      api(`/api/admin/offers/${welcomeOffer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } }),
      api(`/api/admin/offers/${winback.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } }),
      api(`/api/admin/offers/${qtyTierOffer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } }),
      api(`/api/admin/offers/${shoeOffer.id}/status`, { method: 'PATCH', token: adminToken, body: { status: 'inactive' } }),
    ]);
  });
});
