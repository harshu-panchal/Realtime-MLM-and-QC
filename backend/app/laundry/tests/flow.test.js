// One laundry order from booking to delivery, through the customer, seller and
// driver APIs. Runs on a temporary in-memory database, never the real one.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

process.env.USE_MOCK_OTP = 'true';
process.env.ADMIN_GATEWAY_KEY = crypto.randomBytes(32).toString('hex');
process.env.LAUNDRY_UPLOAD_DIR = path.join(os.tmpdir(), `laundry-flow-${process.pid}`);

import express from 'express';
import { mainApiGateway } from './helpers/mainApiGateway.js';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;

import { notFound, errorHandler } from '../middleware/errors.js';
import { Customer } from '../models/Customer.js';
import { CustomerSession } from '../models/CustomerSession.js';
import { Shop } from '../models/Shop.js';
import { Driver } from '../models/Driver.js';
import { Session } from '../models/Session.js';
import { Zone } from '../models/Zone.js';
import { Order, STAGE } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { PushToken } from '../models/PushToken.js';
import { getSettings } from '../models/Settings.js';
import * as dispatch from '../services/dispatch.js';
import * as notifier from '../services/notifier.js';
import * as push from '../services/push.js';
import { sha256 } from '../utils/otp.js';
import { dayKey, addDays } from '../utils/time.js';
import __mongodb_memory_server from 'mongodb-memory-server';
import __customer from '../routes/customer/index.js';
import __seller from '../routes/seller/index.js';
import __driver from '../routes/driver/index.js';
import __admin from '../routes/admin/index.js';

const PIN = { lat: 22.7533, lng: 75.8937 };
const PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

let db;
let server;
let base;
const sent = [];
const people = {};

async function call(url, { token, body, method = body ? 'POST' : 'GET', headers = {} } = {}) {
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
  const data = response.status === 204 ? null : await response.json();
  return { status: response.status, data };
}

async function ok(url, options) {
  const result = await call(url, options);
  assert.ok(result.status < 300, `${url} -> ${result.status} ${JSON.stringify(result.data)}`);
  return result.data;
}

const admin = () => ({
  'x-gateway-key': process.env.ADMIN_GATEWAY_KEY,
  'x-gateway-role': 'admin',
  'x-admin-email': 'test@example.com',
});

/** Runs the notifier and returns what it sent, as "device: title". */
async function pushed() {
  sent.length = 0;
  await notifier.tick();
  return sent.flatMap((m) => m.tokens.map((t) => `${t.split('-')[0]}: ${m.notification.title}`)).sort();
}

const device = (name) => `${name}-${'x'.repeat(30)}`;

async function login(Model, fields) {
  const token = crypto.randomBytes(24).toString('base64url');
  await Model.create({ ...fields, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3600_000) });
  return token;
}

describe('A laundry order across all the apps', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('laundry_flow_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

    push.setTransport(async (message) => {
      sent.push(message);
      return { successCount: message.tokens.length, responses: message.tokens.map(() => ({})) };
    });

    const app = express();
    app.use(express.json());
    app.use(mainApiGateway);
    app.use('/api/customer', __customer);
    app.use('/api/seller', __seller);
    app.use('/api/driver', __driver);
    app.use('/api/admin', __admin);
    app.use(notFound);
    app.use(errorHandler);
    server = app.listen(0);
    base = `http://127.0.0.1:${server.address().port}/api`;

    const settings = await getSettings();
    settings.orderRules = { minOrder: 50, codEnabled: true };
    settings.billing.driver = { pickupPerKm: 10, deliveryPerKm: 10, commissionRate: 0 };
    settings.billing.shop = { address: 'Hub', ...PIN };
    settings.dispatch.leadMinutes = 10_000;
    await settings.save();
    await Zone.create({
      name: 'Test zone',
      boundary: [
        { lat: 22.7, lng: 75.85 },
        { lat: 22.8, lng: 75.85 },
        { lat: 22.8, lng: 75.95 },
        { lat: 22.7, lng: 75.95 },
      ],
    });

    const customer = await Customer.create({
      name: 'Test Customer',
      phone: '9000000001',
      referralCode: 'FLOWTEST',
      joinedAt: new Date(),
      addresses: [{ label: 'Home', line: '1 Test Street', area: 'Vijay Nagar', location: { lat: PIN.lat + 0.02, lng: PIN.lng } }],
    });
    people.address = customer.addresses[0].id;
    people.customer = await login(CustomerSession, { customer: customer._id });

    const shop = await Shop.create({
      phone: '9000000002',
      ownerName: 'Test Owner',
      name: 'Test Laundry',
      address: '2 Test Street',
      location: PIN,
      status: 'approved',
      categories: [{ name: 'Wash', type: 'wash-iron', items: [{ name: 'Shirt', pricingModel: 'piece', price: 100 }] }],
    });
    people.shopId = shop.id;
    people.item = shop.categories[0].items[0].id;
    await ok('/seller/auth/otp', { body: { phone: shop.phone } });
    people.seller = (await ok('/seller/auth/login', { body: { phone: shop.phone, otp: '1234' } })).token;

    const driver = await Driver.create({
      name: 'Test Driver',
      phone: '9000000003',
      status: 'approved',
      online: true,
      location: { ...PIN, at: new Date() },
    });
    people.driver = await login(Session, { driver: driver._id });

    await notifier.baseline();
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await db?.stop();
  });

  const orderNow = () => Order.findOne({ code: people.code });
  const sellerStep = (step, extra) =>
    ok(`/seller/orders/${people.code}/advance`, { token: people.seller, body: { step, ...extra } });

  async function acceptTrip(type) {
    // A partner shop's pickup is the seller's to arrange first, so the automatic
    // search skips it. The admin can still send it to the nearest driver.
    if (type === 'pickup') await dispatch.dispatchNow(await orderNow());
    await dispatch.tick();
    const job = await Job.findOne({ orderId: people.code, type, status: 'offered' });
    assert.ok(job, `a ${type} request is offered: ${JSON.stringify(await dispatch.describe(await orderNow()))}`);
    assert.ok((await pushed()).includes(`driver: New ${type} request`));
    await ok(`/driver/jobs/${job.id}/accept`, { token: people.driver, method: 'POST' });
    return job;
  }

  function completion(fields) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
    form.append('photo', new Blob([PHOTO], { type: 'image/jpeg' }), 'photo.jpg');
    return form;
  }

  it('saves a device for each app', async () => {
    for (const [app, name] of [['customer', 'customer'], ['seller', 'shop'], ['driver', 'driver']]) {
      await ok(`/${app}/push`, { token: people[app], body: { token: device(name) } });
    }
    assert.equal(await PushToken.countDocuments(), 3);
    assert.equal((await call('/seller/push', { body: { token: device('shop') } })).status, 401);
  });

  it('books an order and alerts the shop', async () => {
    const { order } = await ok('/customer/orders', {
      token: people.customer,
      body: {
        addressId: people.address,
        shopId: people.shopId,
        items: [{ id: people.item, qty: 2 }],
        payment: 'cod',
        pickupDay: addDays(dayKey(), 1),
        slot: '10-12',
      },
    });
    people.code = order.code;
    assert.deepEqual(await pushed(), ['shop: New laundry order']);
    assert.deepEqual(await pushed(), [], 'nothing is announced twice');
  });

  it('refuses a full pickup time and flags a late pickup', async () => {
    const settings = await getSettings();
    const slot = settings.slots.find((s) => s.id === '10-12');
    slot.capacity = 1;
    await settings.save();
    const day = addDays(dayKey(), 1);
    const body = {
      addressId: people.address,
      shopId: people.shopId,
      items: [{ id: people.item, qty: 2 }],
      payment: 'cod',
      pickupDay: day,
      slot: '10-12',
    };
    const refused = await call('/customer/orders', { token: people.customer, body });
    assert.equal(refused.status, 409);
    assert.match(JSON.stringify(refused.data), /full/);
    const catalog = await ok('/customer/catalog', { token: people.customer });
    assert.deepEqual(catalog.slots.find((s) => s.id === '10-12').fullDays, [day]);
    slot.capacity = 0;
    await settings.save();

    const dashboard = () => ok('/admin/dashboard', { headers: admin() });
    assert.deepEqual((await dashboard()).urgent, []);
    await Order.updateOne({ code: people.code }, { pickupDay: addDays(dayKey(), -1) });
    assert.deepEqual((await dashboard()).urgent, [people.code]);
    await Order.updateOne({ code: people.code }, { pickupDay: day });
  });

  it('saves and removes a profile photo', async () => {
    const put = (photo) => call('/customer/me/photo', { token: people.customer, method: 'PUT', body: { photo } });
    const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const saved = await put(photo);
    assert.equal(saved.status, 200);
    assert.equal(saved.data.customer.photo, photo);
    assert.equal((await put('https://example.com/a.jpg')).status, 400);
    assert.equal((await put(`data:image/jpeg;base64,/9j/${'A'.repeat(90_000)}`)).status, 400);
    assert.equal((await put('')).data.customer.photo, '');
  });

  it('lets the admin add a pickup slot', async () => {
    const add = (body) => call('/admin/catalog/slots', { headers: admin(), body });
    const added = await add({ start: '11:30', end: '13:00', capacity: 3 });
    assert.equal(added.status, 201);
    const { slots } = added.data;
    const at = slots.findIndex((s) => s.id === '11:30-13:00');
    assert.deepEqual(slots[at], { id: '11:30-13:00', label: '11:30 AM – 1 PM', open: true, capacity: 3 });
    assert.equal(slots[at - 1].id, '10-12', 'kept in time order');
    assert.equal((await add({ start: '11:30', end: '13:00' })).status, 409);
    assert.equal((await add({ start: '13:00', end: '11:00' })).status, 400);
    assert.equal((await add({ start: '', end: '11:00' })).status, 400);
  });

  it('is picked up by a driver', async () => {
    const job = await acceptTrip('pickup');
    const { pickupOtp } = await orderNow();
    await ok(`/driver/jobs/${job.id}/complete`, {
      token: people.driver,
      body: completion({ otp: pickupOtp, bags: 1, pieces: 2, weightKg: 1 }),
    });
    assert.equal((await orderNow()).stage, STAGE.PICKED_UP);
    assert.ok((await pushed()).some((line) => line.startsWith('customer: Order #')));
  });

  it('shows the driver what was booked', async () => {
    const order = await Order.findOne({ code: people.code });
    const job = await Job.findOne({ orderId: people.code, type: 'pickup' });
    const detail = await ok(`/driver/jobs/${job.id}`, { token: people.driver });
    assert.deepEqual(detail.items, order.items.map(({ name, qty }) => ({ name, qty })));
  });

  it('shows the shop receiving the clothes to the customer and admin', async () => {
    const order = await Order.findOne({ code: people.code });
    const before = order.shopReceivedAt;
    order.shopReceivedAt = new Date();
    await order.save();
    const mine = await ok(`/customer/orders/${people.code}`, { token: people.customer });
    const theirs = await ok(`/admin/orders/${people.code}`, { headers: admin() });
    assert.equal(mine.order.shopStatus, 'Received by shop');
    assert.equal(theirs.order.shopStatus, 'Received by shop');
    order.shopReceivedAt = before;
    await order.save();
  });

  it('is washed by the shop', async () => {
    await sellerStep('receive');
    await sellerStep('wash');
    await sellerStep('ready');
    assert.equal((await orderNow()).stage, STAGE.READY);
  });

  it('is delivered, with the cash collected', async () => {
    const job = await acceptTrip('delivery');
    await sellerStep('handover');
    const order = await orderNow();
    await ok(`/driver/jobs/${job.id}/complete`, {
      token: people.driver,
      body: completion({ otp: order.deliveryOtp, cashStatus: 'collected' }),
    });
    const done = await orderNow();
    assert.equal(done.stage, STAGE.DELIVERED);
    assert.equal(done.payment.paid, true);

    const earnings = await ok('/seller/earnings', { token: people.seller });
    assert.equal(earnings.orders[0].code, people.code);
    assert.equal(earnings.orders[0].gross, 200);
    assert.equal(earnings.orders[0].rate, 10);
    assert.equal(earnings.orders[0].commission, 20);
    assert.equal(earnings.orders[0].net, 180);
  });

  it('shows the admin the codes, photos and trips', async () => {
    const { order } = await ok(`/admin/orders/${people.code}`, { headers: admin() });
    const stored = await orderNow();
    assert.deepEqual(order.otp, { pickup: stored.pickupOtp, delivery: stored.deliveryOtp });
    assert.deepEqual(order.proof, { pickup: true, delivery: true });
    assert.equal(order.trips.filter((t) => t.status === 'done' && t.driverName === 'Test Driver').length, 2);
    assert.ok(order.placedAt && order.stageTimes[STAGE.DELIVERED]);
  });

  it('sends an admin broadcast to drivers only', async () => {
    sent.length = 0;
    const result = await ok('/admin/notifications', {
      headers: admin(),
      body: { audience: 'all_drivers', title: 'Hello', message: 'Test message' },
    });
    assert.equal(result.devices, 1);
    assert.deepEqual(sent[0].tokens, [device('driver')]);
  });

  it('stops notifying a device that was removed', async () => {
    await ok('/driver/push', { token: people.driver, method: 'DELETE', body: { token: device('driver') } });
    assert.equal(await PushToken.countDocuments({ audience: 'driver' }), 0);
  });
});
