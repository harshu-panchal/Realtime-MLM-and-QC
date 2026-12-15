// Customer-selectable pickup and return: the four combinations end to end, the
// admin and seller settings that control them, fees, hand-over codes, changes
// and reminders. Runs on a temporary in-memory database, never the real one.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

process.env.USE_MOCK_OTP = 'true';
process.env.ADMIN_GATEWAY_KEY = crypto.randomBytes(32).toString('hex');
process.env.LAUNDRY_UPLOAD_DIR = path.join(os.tmpdir(), `laundry-logistics-${process.pid}`);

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
import { JobEvent } from '../models/JobEvent.js';
import { PushToken } from '../models/PushToken.js';
import { AppNotification } from '../models/AppNotification.js';
import { SellerDriverLink } from '../models/SellerDriverLink.js';
import { getSettings } from '../models/Settings.js';
import * as dispatch from '../services/dispatch.js';
import * as notifier from '../services/notifier.js';
import * as push from '../services/push.js';
import { sweep } from '../services/logisticsSweep.js';
import { straightLineKm, ROAD_FACTOR } from '../services/distance.js';
import { tieredFee } from '../services/billing.js';
import { sha256 } from '../utils/otp.js';
import { dayKey, addDays } from '../utils/time.js';
import __mongodb_memory_server from 'mongodb-memory-server';
import __customer from '../routes/customer/index.js';
import __seller from '../routes/seller/index.js';
import __driver from '../routes/driver/index.js';
import __admin from '../routes/admin/index.js';
import * as __assignment from '../services/assignment.js';

const PIN = { lat: 22.7533, lng: 75.8937 };
const PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const TOMORROW = addDays(dayKey(), 1);
const SLOT = '19-21';
const PICKUP_FEE = 30;
const DELIVERY_FEE = 40;
const ADMIN = { 'x-gateway-key': process.env.ADMIN_GATEWAY_KEY, 'x-gateway-role': 'admin', 'x-admin-email': 'ops@example.com' };

let db;
let server;
let base;
const sent = [];
const who = {};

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

async function login(Model, fields) {
  const token = crypto.randomBytes(24).toString('base64url');
  await Model.create({ ...fields, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3600_000) });
  return token;
}

function completion(fields) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  form.append('photo', new Blob([PHOTO], { type: 'image/jpeg' }), 'photo.jpg');
  return form;
}

/** Runs the notifier and returns what it sent, as "device: title". */
async function pushed() {
  sent.length = 0;
  await notifier.tick();
  return sent.flatMap((m) => m.tokens.map((t) => `${t.split('-')[0]}: ${m.notification.title}`)).sort();
}

const book = (pickupMethod, returnMethod, extra = {}) =>
  call('/customer/orders', {
    token: who.customer,
    body: {
      addressId: who.home,
      items: [{ id: who.item, qty: 2 }],
      shopId: who.shopId,
      pickupDay: TOMORROW,
      slot: SLOT,
      payment: 'cod',
      pickupMethod,
      returnMethod,
      ...extra,
    },
  });

async function place(pickupMethod, returnMethod, extra) {
  const { status, data } = await book(pickupMethod, returnMethod, extra);
  assert.equal(status, 201, JSON.stringify(data));
  return data.order.code;
}

const orderOf = (code) => Order.findOne({ code });
const sellerOrder = async (code) => (await ok('/seller/orders', { token: who.seller })).orders.find((o) => o.code === code);
const customerOrder = async (code) => (await ok(`/customer/orders/${code}`, { token: who.customer })).order;
const step = (code, s, extra) => ok(`/seller/orders/${code}/advance`, { token: who.seller, body: { step: s, ...extra } });
const chooseReturn = (code, method, extra) =>
  ok(`/customer/orders/${code}/return-choice`, { token: who.customer, body: { method, ...extra } });
const actions = async (code) => (await sellerOrder(code)).actions.map((a) => a.step);

/** The seller's own driver takes the trip: estimate, assign, driver accepts. */
async function personalTrip(code, leg) {
  const base_ = `/seller/orders/${code}/${leg === 'pickup' ? 'assignment' : 'return-assignment'}`;
  const view = await ok(base_, { token: who.seller });
  if (view.canSetEstimate) await ok(`${base_}/estimate`, { token: who.seller, body: { minutes: 5 } });
  await ok(`${base_}/personal`, { token: who.seller, body: { linkId: who.linkId } });
  const job = await Job.findOne({ orderId: code, type: leg, status: 'offered' });
  assert.ok(job, `the ${leg} is offered to the seller's driver`);
  await ok(`/driver/jobs/${job.id}/accept`, { token: who.driver, method: 'POST' });
  return job;
}

describe('Customer-selectable pickup and return', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('laundry_logistics_test'));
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
    settings.billing.pickupFee = PICKUP_FEE;
    settings.billing.deliveryFee = DELIVERY_FEE;
    settings.billing.driver = { pickupPerKm: 10, deliveryPerKm: 10, commissionRate: 0 };
    settings.billing.shop = { address: 'Hub', ...PIN };
    settings.dispatch.leadMinutes = 10_000;
    await settings.save();
    who.zone = await Zone.create({
      name: 'Test zone',
      boundary: [
        { lat: 22.7, lng: 75.85 },
        { lat: 22.8, lng: 75.85 },
        { lat: 22.8, lng: 75.95 },
        { lat: 22.7, lng: 75.95 },
      ],
    });
    who.far = await Zone.create({
      name: 'Far zone',
      boundary: [
        { lat: 23.0, lng: 76.0 },
        { lat: 23.1, lng: 76.0 },
        { lat: 23.1, lng: 76.1 },
        { lat: 23.0, lng: 76.1 },
      ],
    });

    const customer = await Customer.create({
      name: 'Test Customer',
      phone: '9000000011',
      referralCode: 'LOGITEST',
      joinedAt: new Date(),
      walletBalance: 0,
      addresses: [
        { label: 'Home', line: '1 Home Street', area: 'Vijay Nagar', location: { lat: PIN.lat + 0.02, lng: PIN.lng } },
        { label: 'Office', line: '9 Office Road', area: 'Palasia', location: { lat: PIN.lat - 0.02, lng: PIN.lng } },
        { label: 'Far', line: '5 Far Lane', area: 'Elsewhere', location: { lat: 23.05, lng: 76.05 } },
      ],
    });
    who.customerId = customer._id;
    who.home = customer.addresses[0].id;
    who.office = customer.addresses[1].id;
    who.farAddress = customer.addresses[2].id;
    who.customer = await login(CustomerSession, { customer: customer._id });

    const shop = await Shop.create({
      phone: '9000000012',
      ownerName: 'Test Owner',
      name: 'Test Laundry',
      address: '2 Shop Street, Indore',
      location: PIN,
      status: 'approved',
      categories: [{ name: 'Wash', type: 'wash-iron', items: [{ name: 'Shirt', pricingModel: 'piece', price: 100 }] }],
    });
    who.shopId = shop.id;
    who.item = shop.categories[0].items[0].id;
    await ok('/seller/auth/otp', { body: { phone: shop.phone } });
    who.seller = (await ok('/seller/auth/login', { body: { phone: shop.phone, otp: '1234' } })).token;

    const driver = await Driver.create({
      name: 'Own Driver',
      phone: '9000000013',
      status: 'approved',
      online: true,
      location: { ...PIN, at: new Date() },
    });
    who.driverId = driver._id;
    who.driver = await login(Session, { driver: driver._id });
    who.linkId = (
      await SellerDriverLink.create({ shop: shop._id, driver: driver._id, phone: driver.phone, name: driver.name, status: 'active' })
    ).id;

    for (const [app, audience, owner] of [
      ['customer', 'customer', customer._id],
      ['shop', 'shop', shop._id],
      ['driver', 'driver', driver._id],
    ]) {
      await PushToken.create({ audience, owner, token: `${app}-${'x'.repeat(30)}` });
    }
    await notifier.baseline();
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
    await db?.stop();
  });

  // ---------------------------------------------------------------- checkout

  it('offers all four methods with server prices, and slots by day', async () => {
    const view = await ok(`/customer/logistics/options?shopId=${who.shopId}&addressId=${who.home}`, { token: who.customer });
    const by = (list) => Object.fromEntries(list.map((m) => [m.method, m]));
    const pickup = by(view.pickup);
    const back = by(view.return);
    assert.equal(pickup.SELF_DROP_OFF.enabled, true);
    assert.equal(pickup.SELF_DROP_OFF.fee, 0);
    assert.equal(pickup.SELLER_PICKUP.fee, 0);
    assert.equal(back.SELF_COLLECTION.fee, 0);
    assert.equal(back.SELLER_DELIVERY.fee, 0);
    assert.equal(view.shop.address, '2 Shop Street, Indore');
    assert.ok(pickup.SELF_DROP_OFF.slots.some((s) => s.id === SLOT && !s.closedDays[TOMORROW]));
  });

  it('charges no fee for a self-service leg, whatever the app sends', async () => {
    const quote = await ok('/customer/quote', {
      token: who.customer,
      body: {
        items: [{ id: who.item, qty: 2 }],
        shopId: who.shopId,
        addressId: who.home,
        pickupMethod: 'SELF_DROP_OFF',
        returnMethod: 'SELLER_DELIVERY',
        pickupFee: 999,
        deliveryFee: 0,
      },
    });
    assert.equal(quote.bill.platformFee, 0);
    assert.equal(quote.bill.pickupFee, 0);
    assert.equal(quote.bill.deliveryFee, 0);
    assert.equal(quote.bill.total, 200);
    assert.equal(quote.logistics.pickupMethod, 'SELF_DROP_OFF');
  });

  it('refuses a driver leg to an address the shop does not serve', async () => {
    const { status, data } = await book('SELLER_PICKUP', 'SELF_COLLECTION', { addressId: who.farAddress });
    assert.equal(status, 409);
    assert.match(data.error, /does not serve|outside|does not pick up/i);
    // Coming to the shop needs no zone at the customer's end.
    const walkIn = await book('SELF_DROP_OFF', 'SELF_COLLECTION', { addressId: who.farAddress });
    assert.equal(walkIn.status, 201, JSON.stringify(walkIn.data));
  });

  // ---------------------------------------------------------------- A: self both ways

  it('A. self drop-off + self collection: no driver at all, codes at the counter', async () => {
    const code = await place('SELF_DROP_OFF', 'SELF_COLLECTION');
    let order = await orderOf(code);
    assert.equal(order.pickupFee, 0);
    assert.equal(order.deliveryFee, 0);
    assert.equal(order.total, 200);
    assert.equal(order.assignment, undefined, 'no pickup assignment');
    assert.equal(order.pickupDetails.shopAddress, '2 Shop Street, Indore');

    let mine = await customerOrder(code);
    assert.equal(mine.statusKey, 'AWAITING_DROP_OFF');
    assert.equal(mine.otp.type, 'dropoff');
    assert.ok(!mine.timeline.some((s) => s.key.startsWith('PICKUP_DRIVER')), 'no pickup driver step');

    await dispatch.tick();
    assert.deepEqual(await actions(code), ['accept', 'dropoff']);

    // A wrong code changes nothing; a drop-off needs the pieces counted.
    const wrong = order.pickupOtp === '0000' ? '1111' : '0000';
    const wrongCode = await call(`/seller/orders/${code}/advance`, { token: who.seller, body: { step: 'dropoff', otp: wrong, pieces: 2 } });
    assert.equal(wrongCode.status, 400);
    assert.equal((await call(`/seller/orders/${code}/advance`, { token: who.seller, body: { step: 'dropoff', otp: order.pickupOtp } })).status, 400);
    await step(code, 'dropoff', { otp: order.pickupOtp, pieces: 3 });
    const repeat = await call(`/seller/orders/${code}/advance`, { token: who.seller, body: { step: 'dropoff', otp: order.pickupOtp, pieces: 3 } });
    assert.equal(repeat.status, 409, 'a second confirmation is refused');

    order = await orderOf(code);
    assert.equal(order.stage, STAGE.PICKED_UP);
    assert.equal(order.pickupDetails.countedPieces, 3);
    assert.equal(order.pickupDetails.handoverBy, 'customer');
    assert.ok(order.pickupDetails.handoverAt);
    assert.equal((await customerOrder(code)).statusKey, 'RECEIVED_AT_STORE');

    await step(code, 'wash');
    assert.deepEqual(await actions(code), ['quality', 'readyCollect']);
    await step(code, 'quality');
    mine = await customerOrder(code);
    assert.equal(mine.statusLabel, 'In process', 'quality check is part of processing for a self-service booking');
    assert.deepEqual(
      mine.timeline.map((s) => s.label),
      [
        'Booking confirmed',
        'Waiting for drop-off of clothes',
        'Clothes received',
        'In process',
        'Waiting for clothes to be collected',
        'Completed',
      ],
    );
    await step(code, 'readyCollect');
    order = await orderOf(code);
    assert.equal(order.stage, STAGE.READY);
    assert.equal(order.returnAssignment, undefined, 'no return assignment');
    assert.ok(order.returnDetails.readyAt);
    assert.equal((await customerOrder(code)).awaitingReturnChoice, true);
    assert.equal((await customerOrder(code)).otp, null, 'OTP waits until return choice is picked');
    await chooseReturn(code, 'SELF_COLLECTION');

    order = await orderOf(code);
    mine = await customerOrder(code);
    assert.equal(mine.awaitingReturnChoice, false);
    assert.equal(mine.statusKey, 'READY_FOR_COLLECTION');
    assert.equal(mine.otp.type, 'collection');
    assert.equal(mine.otp.code, order.deliveryOtp);

    await dispatch.tick();
    assert.equal(await Job.countDocuments({ orderId: code }), 0, 'no driver job was ever created');
    assert.ok((await pushed()).includes('customer: Order #' + code));

    await step(code, 'handback', { otp: order.deliveryOtp });
    order = await orderOf(code);
    assert.equal(order.stage, STAGE.DELIVERED);
    assert.equal(order.shopCash, 200, 'cash on delivery taken at the counter');
    assert.equal((await customerOrder(code)).statusKey, 'COLLECTED');
    await ok(`/customer/orders/${code}/confirm-receipt`, { token: who.customer, method: 'POST' });
    assert.equal((await customerOrder(code)).statusKey, 'COMPLETED');
  });

  // ---------------------------------------------------------------- B: driver both ways

  it('B. seller pickup + seller delivery: the hybrid assignment for both trips', async () => {
    const code = await place('SELLER_PICKUP', 'SELLER_DELIVERY');
    let order = await orderOf(code);
    assert.equal(order.pickupFee, 0);
    assert.equal(order.deliveryFee, 0);
    assert.equal(order.shop.commissionRate, 10);
    assert.equal(order.assignment.state, 'AWAITING_ESTIMATE');
    assert.equal((await customerOrder(code)).statusKey, 'PICKUP_DRIVER_PENDING');

    const pickupJob = await personalTrip(code, 'pickup');
    order = await orderOf(code);
    await ok(`/driver/jobs/${pickupJob.id}/complete`, {
      token: who.driver,
      body: completion({ otp: order.pickupOtp, bags: 1, pieces: 2, weightKg: 1 }),
    });
    await step(code, 'receive');
    await step(code, 'wash');
    await step(code, 'quality');
    await step(code, 'ready');

    order = await orderOf(code);
    assert.equal(order.returnAssignment, undefined, 'no driver assignment before customer picks');
    assert.equal((await customerOrder(code)).statusKey, 'RETURN_CHOICE_PENDING');
    await dispatch.tick();
    assert.equal(await Job.countDocuments({ orderId: code, type: 'delivery' }), 0);

    await chooseReturn(code, 'SELLER_DELIVERY');
    order = await orderOf(code);
    assert.equal(order.returnAssignment.state, 'AWAITING_ESTIMATE', 'the return opens the seller window');
    assert.equal((await customerOrder(code)).statusKey, 'RETURN_DRIVER_PENDING');
    await dispatch.tick();
    assert.equal(await Job.countDocuments({ orderId: code, type: 'delivery' }), 0, 'automatic dispatch leaves it to the seller');

    const deliveryJob = await personalTrip(code, 'delivery');
    order = await orderOf(code);
    assert.equal(order.stage, STAGE.OUT_FOR_DELIVERY);
    assert.equal(order.returnAssignment.state, 'DRIVER_ASSIGNED');
    const events = (await pushed()).join('|');
    assert.match(events, /customer: Return driver assigned/);
    assert.match(events, /shop: Driver assigned/);

    const detail = await ok(`/driver/jobs/${deliveryJob.id}`, { token: who.driver });
    assert.equal(detail.job.tripType, 'RETURN');
    assert.equal(detail.job.from, 'shop');
    assert.equal(detail.job.shop.phone, '9000000012');
    assert.equal(detail.job.payment.amount, order.finalPayable);

    await step(code, 'handover');
    await ok(`/driver/jobs/${deliveryJob.id}/complete`, {
      token: who.driver,
      body: completion({ otp: order.deliveryOtp, cashStatus: 'collected' }),
    });
    assert.equal((await orderOf(code)).stage, STAGE.DELIVERED);
    assert.equal((await customerOrder(code)).statusKey, 'DELIVERED');
  });

  // ---------------------------------------------------------------- C: walk in, delivered back

  it('C. self drop-off + seller delivery to another address: only a return trip', async () => {
    const code = await place('SELF_DROP_OFF', 'SELLER_DELIVERY', { returnAddressId: who.office });
    let order = await orderOf(code);
    assert.equal(order.pickupFee, 0);
    assert.equal(order.deliveryFee, 0);
    assert.equal(order.assignment, undefined);
    assert.equal(order.returnDetails.address, '9 Office Road');

    await step(code, 'dropoff', { otp: order.pickupOtp, pieces: 2 });
    await step(code, 'wash');
    await step(code, 'ready');
    await chooseReturn(code, 'SELLER_DELIVERY', { addressId: who.office });
    assert.equal((await orderOf(code)).returnAssignment.state, 'AWAITING_ESTIMATE');

    const job = await personalTrip(code, 'delivery');
    const fresh = await Job.findById(job._id);
    assert.equal(fresh.customer.address, '9 Office Road', 'the driver goes to the return address');
    assert.equal(await Job.countDocuments({ orderId: code, type: 'pickup' }), 0, 'no pickup job');

    // The driver gives the return back before collecting: the seller gets it again.
    await ok(`/driver/jobs/${job.id}/cancel`, { token: who.driver, body: { reason: 'Vehicle broke down' } });
    order = await orderOf(code);
    assert.equal(order.stage, STAGE.READY);
    assert.ok(['PERSONAL_WINDOW', 'PERSONAL_ASSIGNMENT_EXPIRED'].includes(order.returnAssignment.state));
  });

  it('C2. broadcasts a return trip to zone drivers once the seller window ends', async () => {
    const zoneDriver = await Driver.create({
      name: 'Zone Driver',
      phone: '9000000014',
      status: 'approved',
      online: true,
      location: { ...PIN, at: new Date() },
    });
    const token = await login(Session, { driver: zoneDriver._id });
    await PushToken.create({ audience: 'driver', owner: zoneDriver._id, token: `zone-${'x'.repeat(30)}` });
    const code = await place('SELF_DROP_OFF', 'SELLER_DELIVERY');
    await step(code, 'dropoff', { otp: (await orderOf(code)).pickupOtp, pieces: 2 });
    await step(code, 'wash');
    await step(code, 'ready');
    await chooseReturn(code, 'SELLER_DELIVERY');

    const early = await call(`/seller/orders/${code}/return-assignment/broadcast`, { token: who.seller, method: 'POST' });
    assert.equal(early.status, 409, 'not before the seller window has ended');
    await __assignment.expireWindow(code, { force: true, leg: 'delivery' });
    sent.length = 0;
    const view = await ok(`/seller/orders/${code}/return-assignment/broadcast`, { token: who.seller, method: 'POST' });
    assert.equal(view.state, 'BROADCASTING');
    assert.equal(view.leg, 'delivery');

    const { requests } = await ok('/driver/requests', { token });
    const request = requests.find((r) => r.booking === code);
    assert.equal(request.tripType, 'RETURN');
    // Sent the moment the broadcast starts.
    const titles = sent.flatMap((m) => m.tokens.map((t) => `${t.split('-')[0]}: ${m.notification.title}`));
    assert.ok(titles.includes('zone: New return delivery request'), titles.join('|'));
    await ok(`/driver/requests/${request.id}/accept`, { token, method: 'POST' });

    const order = await orderOf(code);
    assert.equal(order.stage, STAGE.OUT_FOR_DELIVERY);
    assert.equal(order.returnAssignment.state, 'DRIVER_ASSIGNED');
    assert.equal(order.returnAssignment.driverType, 'independent');
    const job = await Job.findOne({ orderId: code, type: 'delivery', status: 'assigned' });
    assert.equal(job.assignmentType, 'broadcast');
    assert.equal(String(job.driver), String(zoneDriver._id));
  });

  // ---------------------------------------------------------------- D: picked up, collected

  it('D. seller pickup + self collection: no return trip', async () => {
    const code = await place('SELLER_PICKUP', 'SELF_COLLECTION');
    let order = await orderOf(code);
    assert.equal(order.pickupFee, 0);
    assert.equal(order.deliveryFee, 0);

    const pickupJob = await personalTrip(code, 'pickup');
    await ok(`/driver/jobs/${pickupJob.id}/complete`, {
      token: who.driver,
      body: completion({ otp: order.pickupOtp, bags: 1, pieces: 2, weightKg: 1 }),
    });
    await step(code, 'receive', { pieces: 2 });
    assert.ok((await pushed()).includes('customer: Clothes received at the shop'));
    await step(code, 'wash');
    await step(code, 'readyCollect');
    await chooseReturn(code, 'SELF_COLLECTION');
    order = await orderOf(code);
    assert.equal(order.returnAssignment, undefined);
    await dispatch.tick();
    assert.equal(await Job.countDocuments({ orderId: code, type: 'delivery' }), 0);
    const admin = await ok(`/admin/orders/${code}`, { headers: ADMIN });
    assert.equal(admin.order.leg, null, 'the admin cannot send a driver either');
    const assign = await call(`/admin/orders/${code}/assign`, { headers: ADMIN, body: { driverId: String(who.driverId) } });
    assert.equal(assign.status, 409);
    assert.match(assign.data.error, /collecting the clothes/);
    await step(code, 'handback', { otp: order.deliveryOtp });
    assert.equal((await orderOf(code)).stage, STAGE.DELIVERED);
  });

  // ---------------------------------------------------------------- settings

  it('lets the admin switch a method off, and the seller cannot switch it back on', async () => {
    await ok('/admin/logistics/settings', { method: 'PUT', headers: ADMIN, body: { selfDropOffEnabled: false } });
    const view = await ok(`/customer/logistics/options?shopId=${who.shopId}&addressId=${who.home}`, { token: who.customer });
    assert.equal(view.pickup.find((m) => m.method === 'SELF_DROP_OFF').enabled, false);
    assert.equal((await book('SELF_DROP_OFF', 'SELF_COLLECTION')).status, 409);

    await ok('/seller/logistics', { method: 'PUT', token: who.seller, body: { selfDropOff: false } });
    const refused = await call('/seller/logistics', { method: 'PUT', token: who.seller, body: { selfDropOff: true } });
    assert.equal(refused.status, 409);

    await ok('/admin/logistics/settings', { method: 'PUT', headers: ADMIN, body: { selfDropOffEnabled: true } });
    await ok('/seller/logistics', { method: 'PUT', token: who.seller, body: { selfDropOff: true } });
    const audit = (await ok('/admin/logistics/settings', { headers: ADMIN })).audit;
    assert.ok(audit.some((a) => a.action === 'logistics_updated' && a.changes.selfDropOffEnabled));
  });

  it('keeps the seller from leaving customers no way back', async () => {
    const both = await call('/seller/logistics', {
      method: 'PUT',
      token: who.seller,
      body: { selfCollection: false, sellerDelivery: false },
    });
    assert.equal(both.status, 400);
  });

  it('blocks seller customer-fee overrides while keeping the seller’s own opening hours', async () => {
    const deniedFee = await call('/seller/logistics', {
      method: 'PUT',
      token: who.seller,
      body: { pickupFee: 15 },
    });
    assert.equal(deniedFee.status, 409);

    await ok('/seller/logistics', {
      method: 'PUT',
      token: who.seller,
      body: {
        // Open tomorrow 09:00–18:00 only, so the 7–9 PM drop-off slot is closed.
        hours: [{ day: new Date(`${TOMORROW}T12:00:00Z`).getUTCDay(), open: '09:00', close: '18:00' }],
      },
    });
    const view = await ok(`/customer/logistics/options?shopId=${who.shopId}&addressId=${who.home}`, { token: who.customer });
    assert.equal(view.pickup.find((m) => m.method === 'SELLER_PICKUP').fee, 0);
    const dropOff = view.pickup.find((m) => m.method === 'SELF_DROP_OFF').slots.find((s) => s.id === SLOT);
    assert.ok(dropOff.closedDays[TOMORROW]);
    assert.equal((await book('SELF_DROP_OFF', 'SELF_COLLECTION')).status, 409);
    await ok('/seller/logistics', { method: 'PUT', token: who.seller, body: { pickupFee: null, hours: [] } });
  });

  // ---------------------------------------------------------------- changes

  it('applies a customer’s change before the shop acts with zero customer fee', async () => {
    const code = await place('SELLER_PICKUP', 'SELLER_DELIVERY');
    const before = await orderOf(code);
    const { applied } = await ok(`/customer/orders/${code}/changes`, {
      token: who.customer,
      body: { leg: 'pickup', method: 'SELF_DROP_OFF' },
    });
    assert.equal(applied, true);
    const order = await orderOf(code);
    assert.equal(order.pickupMethod, 'SELF_DROP_OFF');
    assert.equal(order.assignment, undefined, 'the pickup assignment is closed');
    assert.equal(order.pickupFee, 0);
    assert.equal(order.adjustments?.length ?? 0, 0);
    assert.equal(order.balanceDue, 0);
    assert.equal((await customerOrder(code)).cashDue, before.finalPayable);
  });

  it('needs the shop’s approval once it has acted, without charging a delivery fee', async () => {
    const code = await place('SELF_DROP_OFF', 'SELF_COLLECTION');
    await step(code, 'accept');
    const asked = await ok(`/customer/orders/${code}/changes`, {
      token: who.customer,
      body: { leg: 'return', method: 'SELLER_DELIVERY', addressId: who.home },
    });
    assert.equal(asked.applied, false);
    assert.equal((await orderOf(code)).returnMethod, 'SELF_COLLECTION', 'nothing changes until approved');
    assert.ok((await pushed()).includes('shop: Change requested'));

    const pending = (await sellerOrder(code)).pendingChange;
    await ok(`/seller/orders/${code}/changes/${pending.id}/approve`, { token: who.seller, method: 'POST' });
    const order = await orderOf(code);
    assert.equal(order.returnMethod, 'SELLER_DELIVERY');
    assert.equal(order.deliveryFee, 0);
    assert.equal(order.balanceDue, 0);
    assert.equal(order.changes[0].status, 'applied');
    assert.ok((await pushed()).includes('customer: Change approved'));
  });

  it('lets the shop propose a change, which waits for the customer', async () => {
    const code = await place('SELF_DROP_OFF', 'SELLER_DELIVERY');
    const proposed = await ok(`/seller/orders/${code}/changes`, {
      token: who.seller,
      body: { leg: 'return', method: 'SELF_COLLECTION', reason: 'Our driver is on leave' },
    });
    assert.equal(proposed.pending.requestedBy, 'seller');
    assert.equal((await orderOf(code)).returnMethod, 'SELLER_DELIVERY', 'never changed silently');
    const id = proposed.pending.id;
    const self = await call(`/seller/orders/${code}/changes/${id}/approve`, { token: who.seller, method: 'POST' });
    assert.equal(self.status, 403, 'the shop cannot approve its own proposal');
    await ok(`/customer/orders/${code}/changes/${id}/approve`, { token: who.customer, method: 'POST' });
    assert.equal((await orderOf(code)).returnMethod, 'SELF_COLLECTION');
  });

  it('fixes the pickup method once the clothes are at the shop', async () => {
    const code = await place('SELF_DROP_OFF', 'SELF_COLLECTION');
    await step(code, 'dropoff', { otp: (await orderOf(code)).pickupOtp, pieces: 1 });
    const late = await call(`/customer/orders/${code}/changes`, {
      token: who.customer,
      body: { leg: 'pickup', method: 'SELLER_PICKUP' },
    });
    assert.equal(late.status, 409);
  });

  // ---------------------------------------------------------------- reminders

  it('reminds, then flags a missed drop-off once, without cancelling it', async () => {
    const code = await place('SELF_DROP_OFF', 'SELF_COLLECTION');
    const order = await orderOf(code);
    const afterSlot = new Date(order.pickupDetails.windowEndAt.getTime() + 3 * 3600_000);
    const first = await sweep(afterSlot);
    assert.ok(first.dropOffsMissed >= 1);
    const again = await sweep(afterSlot);
    assert.equal(again.dropOffsMissed, 0, 'announced once');
    const titles = await pushed();
    assert.ok(titles.includes('customer: We missed you at the shop'));
    assert.ok(titles.includes('shop: Drop-off missed'));
    const missed = await orderOf(code);
    assert.equal(missed.cancelled, false);
    assert.equal((await sellerOrder(code)).pickupLeg.status, 'NOT_DROPPED_OFF');
    assert.ok(await JobEvent.exists({ orderCode: code, action: 'dropoff_missed' }));
  });

  it('keeps an in-app history of notifications', async () => {
    const inbox = await ok('/customer/notifications', { token: who.customer });
    assert.ok(inbox.notifications.length > 0);
    assert.ok(inbox.unread > 0);
    await ok('/customer/notifications/read', { token: who.customer, body: {} });
    assert.equal((await ok('/customer/notifications', { token: who.customer })).unread, 0);
    assert.ok(await AppNotification.exists({ audience: 'shop' }));
  });

  it('keeps a booking from an app that does not choose on the original flow', async () => {
    const { status, data } = await book(undefined, undefined);
    assert.equal(status, 201, JSON.stringify(data));
    const order = await orderOf(data.order.code);
    assert.equal(order.pickupMethod, undefined);
    assert.equal(order.pickupFee, 0);
    assert.equal(order.deliveryFee, 0);
    assert.equal(order.assignment.state, 'AWAITING_ESTIMATE');
    assert.equal((await customerOrder(order.code)).statusLabel, 'Booking confirmed');
  });

  it('notifies the customer when the shop accepts a booking and exposes timeline/acceptance to the seller', async () => {
    const code = await place('SELF_DROP_OFF', 'SELF_COLLECTION');
    await pushed();
    let sellerView = await sellerOrder(code);
    assert.equal(sellerView.accepted, false);
    assert.equal(sellerView.timeline.length, 6);

    await step(code, 'accept');
    const titles = await pushed();
    assert.ok(titles.includes('customer: Booking accepted'), titles.join('|'));
    assert.ok(!titles.includes('shop: New laundry order'), 'does not re-announce booking creation');

    sellerView = await sellerOrder(code);
    assert.equal(sellerView.accepted, true);
    const inbox = await ok('/customer/notifications', { token: who.customer });
    assert.ok(inbox.notifications.some((n) => n.type === 'order.accepted' && n.orderCode === code));

    const freshOrder = await orderOf(code);
    await step(code, 'dropoff', { otp: freshOrder.pickupOtp, pieces: 1 });
    await step(code, 'wash');
    await step(code, 'readyCollect');
    await chooseReturn(code, 'SELF_COLLECTION');
    await step(code, 'handback', { otp: (await orderOf(code)).deliveryOtp });

    sellerView = await sellerOrder(code);
    assert.equal(sellerView.customerConfirmed, false);
    assert.deepEqual(await actions(code), ['complete']);
    await step(code, 'complete');
    assert.equal((await sellerOrder(code)).customerConfirmed, true);
    assert.deepEqual(await actions(code), []);
    assert.equal((await customerOrder(code)).statusKey, 'COMPLETED');
  });

  it('keeps customer fees at 0 and takes commission from the seller', async () => {
    const initial = await ok('/admin/billing', { headers: ADMIN });
    assert.equal(initial.shopCommissionRate, 10);
    assert.equal(initial.billing.platformFee, 0);
    assert.equal(initial.billing.pickupFee, 0);
    assert.equal(initial.billing.deliveryFee, 0);
    assert.equal(initial.billing.freeDeliveryAbove, 0);

    const updated = await ok('/admin/billing', {
      method: 'PUT',
      headers: ADMIN,
      body: {
        ...initial.billing,
        platformFee: 25,
        pickupFee: 30,
        deliveryFee: 40,
        freeDeliveryAbove: 500,
        shopCommissionRate: 15,
      },
    });
    assert.equal(updated.shopCommissionRate, 15);
    assert.equal(updated.billing.platformFee, 0);
    assert.equal(updated.billing.pickupFee, 0);
    assert.equal(updated.billing.deliveryFee, 0);
    assert.equal(updated.billing.freeDeliveryAbove, 0);

    const earnings = await ok('/seller/earnings', { token: who.seller });
    const row = earnings.orders[0];
    assert.equal(row.gross, 200);
    assert.equal(row.rate, 10);
    assert.equal(row.commission, 20);
    assert.equal(row.net, -20);

    await ok('/admin/billing', {
      method: 'PUT',
      headers: ADMIN,
      body: { ...updated.billing, shopCommissionRate: 10 },
    });
  });

  it('charges the tiered base+included-km+extra-km fee once the admin switches it on', async () => {
    const before_ = await ok('/admin/billing', { headers: ADMIN });
    await ok('/admin/logistics/settings', {
      method: 'PUT',
      headers: ADMIN,
      body: { pickupChargesEnabled: true, returnChargesEnabled: true },
    });
    await ok('/admin/billing', {
      method: 'PUT',
      headers: ADMIN,
      body: {
        ...before_.billing,
        customerFee: {
          pickup: { baseFee: 40, includedKm: 2, perKmAfter: 10 },
          delivery: { baseFee: 40, includedKm: 2, perKmAfter: 10 },
        },
      },
    });

    const km = straightLineKm(PIN, { lat: PIN.lat + 0.02, lng: PIN.lng }) * ROAD_FACTOR;
    const expectedPickup = tieredFee({ baseFee: 40, includedKm: 2, perKmAfter: 10 }, km).amount;

    const quote = await ok('/customer/quote', {
      token: who.customer,
      body: {
        items: [{ id: who.item, qty: 2 }],
        shopId: who.shopId,
        addressId: who.home,
        pickupMethod: 'SELLER_PICKUP',
        returnMethod: 'SELF_COLLECTION',
      },
    });
    assert.ok(expectedPickup > 0, 'the fixture distance should exceed the included 2 km');
    assert.equal(quote.bill.pickupFee, expectedPickup);
    assert.equal(quote.bill.deliveryFee, 0);
    assert.equal(quote.bill.total, Math.round(200 + expectedPickup));

    // Switching the charges back off (as the suite found them) returns to ₹0.
    await ok('/admin/logistics/settings', {
      method: 'PUT',
      headers: ADMIN,
      body: { pickupChargesEnabled: false, returnChargesEnabled: false },
    });
    const after_ = await ok('/customer/quote', {
      token: who.customer,
      body: {
        items: [{ id: who.item, qty: 2 }],
        shopId: who.shopId,
        addressId: who.home,
        pickupMethod: 'SELLER_PICKUP',
        returnMethod: 'SELF_COLLECTION',
      },
    });
    assert.equal(after_.bill.pickupFee, 0);
  });

  // ---------------------------------------------------------------- ready-time popup choice

  it('waits at READY for customer choice and switches cleanly to driver delivery or self-collection', async () => {
    // 1. Placed as self-collection, then switched to driver delivery via the ready popup.
    const toDriver = await place('SELF_DROP_OFF', 'SELF_COLLECTION');
    await step(toDriver, 'dropoff', { otp: (await orderOf(toDriver)).pickupOtp, pieces: 2 });
    await step(toDriver, 'wash');
    await step(toDriver, 'quality');
    await step(toDriver, 'readyCollect');

    let sellerView = await sellerOrder(toDriver);
    assert.equal(sellerView.awaitingReturnChoice, true);
    assert.deepEqual(sellerView.actions, [], 'seller waits until customer answers the popup');
    const choices = await ok(`/customer/orders/${toDriver}/return-choice`, { token: who.customer });
    assert.equal(choices.awaiting, true);
    assert.equal(choices.options.SELLER_DELIVERY.enabled, true);
    assert.equal(choices.options.SELF_COLLECTION.enabled, true);

    await chooseReturn(toDriver, 'SELLER_DELIVERY', { addressId: who.office });
    const dup = await call(`/customer/orders/${toDriver}/return-choice`, {
      token: who.customer,
      body: { method: 'SELF_COLLECTION' },
    });
    assert.equal(dup.status, 409, 'cannot re-submit once confirmed');

    const updatedDriverOrder = await orderOf(toDriver);
    assert.equal(updatedDriverOrder.returnMethod, 'SELLER_DELIVERY');
    assert.equal(updatedDriverOrder.returnDetails.address, '9 Office Road');
    assert.equal(updatedDriverOrder.returnAssignment.state, 'AWAITING_ESTIMATE');

    const job = await personalTrip(toDriver, 'delivery');
    await step(toDriver, 'handover');
    await ok(`/driver/jobs/${job.id}/complete`, {
      token: who.driver,
      body: completion({ otp: (await orderOf(toDriver)).deliveryOtp, cashStatus: 'collected' }),
    });
    assert.equal((await orderOf(toDriver)).stage, STAGE.DELIVERED);

    // 2. Placed as driver delivery, then switched to self-collection via the ready popup.
    const toSelf = await place('SELF_DROP_OFF', 'SELLER_DELIVERY');
    await step(toSelf, 'dropoff', { otp: (await orderOf(toSelf)).pickupOtp, pieces: 2 });
    await step(toSelf, 'wash');
    await step(toSelf, 'quality');
    await step(toSelf, 'ready');

    assert.equal((await customerOrder(toSelf)).awaitingReturnChoice, true);
    await chooseReturn(toSelf, 'SELF_COLLECTION');
    sellerView = await sellerOrder(toSelf);
    assert.equal(sellerView.awaitingReturnChoice, false);
    assert.deepEqual(
      sellerView.actions.map((a) => a.step),
      ['handback'],
      'self-collection enables counter handback',
    );
    await dispatch.tick();
    assert.equal(await Job.countDocuments({ orderId: toSelf, type: 'delivery' }), 0);

    await step(toSelf, 'handback', { otp: (await orderOf(toSelf)).deliveryOtp });
    const finished = await orderOf(toSelf);
    assert.equal(finished.stage, STAGE.DELIVERED);
    assert.equal(finished.shopCash, 200);

    // 3. When only one return option is offered, READY proceeds without waiting.
    await ok('/admin/logistics/settings', {
      method: 'PUT',
      headers: ADMIN,
      body: { selfCollectionEnabled: false },
    });
    const direct = await place('SELF_DROP_OFF', 'SELLER_DELIVERY');
    await step(direct, 'dropoff', { otp: (await orderOf(direct)).pickupOtp, pieces: 1 });
    await step(direct, 'wash');
    await step(direct, 'ready');
    assert.equal((await customerOrder(direct)).awaitingReturnChoice, false);
    assert.equal((await orderOf(direct)).returnAssignment.state, 'AWAITING_ESTIMATE');
    await ok('/admin/logistics/settings', {
      method: 'PUT',
      headers: ADMIN,
      body: { selfCollectionEnabled: true },
    });
  });

  // ---------------------------------------------------------------- multi-day & arrival add-ons

  it('books multiple pickup days in one COD or online checkout for regular/daily bookings', async () => {
    const day2 = addDays(TOMORROW, 1);
    const quoteRes = await ok('/customer/quote', {
      token: who.customer,
      body: {
        items: [{ id: who.item, qty: 2 }],
        shopId: who.shopId,
        addressId: who.home,
        pickupMethod: 'SELLER_PICKUP',
        returnMethod: 'SELLER_DELIVERY',
        pickupDays: [TOMORROW, day2],
      },
    });
    assert.equal(quoteRes.bill.total, 200);
    assert.equal(quoteRes.multiDay.count, 2);
    assert.equal(quoteRes.multiDay.finalPayable, 400);

    const created = await ok('/customer/orders', {
      token: who.customer,
      body: {
        addressId: who.home,
        items: [{ id: who.item, qty: 2 }],
        shopId: who.shopId,
        pickupDay: TOMORROW,
        pickupDays: [TOMORROW, day2],
        slot: SLOT,
        payment: 'cod',
        pickupMethod: 'SELLER_PICKUP',
        returnMethod: 'SELLER_DELIVERY',
        expectedTotal: 400,
      },
    });
    assert.equal(created.orders.length, 2);
    assert.equal(created.orders[0].pickupDay, TOMORROW);
    assert.equal(created.orders[1].pickupDay, day2);
    assert.ok(created.orders[0].batchId);
    assert.equal(created.orders[0].batchId, created.orders[1].batchId);
    assert.equal(created.orders[0].batchIndex, 1);
    assert.equal(created.orders[1].batchIndex, 2);
    assert.equal(created.orders[1].batchTotal, 2);

    const sellerList = (await ok('/seller/orders', { token: who.seller })).orders;
    const sellerDay1 = sellerList.find((o) => o.code === created.orders[0].code);
    const sellerDay2 = sellerList.find((o) => o.code === created.orders[1].code);
    assert.equal(sellerDay1.batchId, created.orders[0].batchId);
    assert.equal(sellerDay1.batchIndex, 1);
    assert.equal(sellerDay1.batchTotal, 2);
    assert.equal(sellerDay1.isRegularDaily, true);
    assert.equal(sellerDay2.batchId, created.orders[1].batchId);
    assert.equal(sellerDay2.batchIndex, 2);
    assert.equal(sellerDay2.isRegularDaily, true);

    const singleCode = await place('SELLER_PICKUP', 'SELLER_DELIVERY');
    const sellerSingle = await sellerOrder(singleCode);
    assert.equal(sellerSingle.batchId, null);
    assert.equal(sellerSingle.batchIndex, null);
    assert.equal(sellerSingle.batchTotal, null);
    assert.equal(sellerSingle.isRegularDaily, false);

    // Online multi-day checkout charges once and creates both orders on verification.
    const init = await ok('/customer/payments/initiate', {
      token: who.customer,
      body: {
        addressId: who.home,
        items: [{ id: who.item, qty: 2 }],
        shopId: who.shopId,
        pickupDay: TOMORROW,
        pickupDays: [TOMORROW, day2],
        slot: SLOT,
        payment: 'online',
        pickupMethod: 'SELLER_PICKUP',
        returnMethod: 'SELLER_DELIVERY',
        expectedTotal: 400,
      },
    });
    assert.equal(init.paymentSession.amount, 400);
    const verified = await ok('/customer/payments/verify', {
      token: who.customer,
      body: {
        paymentSessionId: init.paymentSession.id,
        gatewayOrderId: init.paymentSession.gatewayOrderId,
        gatewayPaymentId: init.paymentSession.demoPaymentId,
        signature: init.paymentSession.demoSignature,
      },
    });
    assert.equal(verified.orders.length, 2);
    assert.equal(verified.orders[0].paid, true);
    assert.equal(verified.orders[1].paid, true);
    assert.equal(verified.orders[0].batchId, verified.orders[1].batchId);
  });

  it('allows driver and customer to add extra items only after driver arrives at pickup', async () => {
    // 1. COD order: blocked before arrival, then driver + customer add items once arrived.
    const codCode = await place('SELLER_PICKUP', 'SELLER_DELIVERY');
    const codJob = await personalTrip(codCode, 'pickup');

    const tooEarlyDriver = await call(`/driver/jobs/${codJob.id}/addons`, {
      token: who.driver,
      body: { items: [{ id: who.item, qty: 1 }] },
    });
    assert.equal(tooEarlyDriver.status, 409, 'driver cannot add items before arriving');
    const tooEarlyCustomer = await call(`/customer/orders/${codCode}/addons`, {
      token: who.customer,
      body: { items: [{ id: who.item, qty: 1 }] },
    });
    assert.equal(tooEarlyCustomer.status, 409, 'customer cannot add items before driver arrives');

    await ok(`/driver/jobs/${codJob.id}/trip`, { token: who.driver, body: { status: 'arrived_at_pickup' } });

    const jobDetail = await ok(`/driver/jobs/${codJob.id}`, { token: who.driver });
    assert.equal(jobDetail.canAddOns, true);
    assert.equal((await customerOrder(codCode)).canAddOnItems, true);

    const driverAdd = await ok(`/driver/jobs/${codJob.id}/addons`, {
      token: who.driver,
      body: { items: [{ id: who.item, qty: 1 }] },
    });
    assert.equal(driverAdd.addedDelta, 100);
    assert.equal(driverAdd.pieces, 3);
    assert.equal(driverAdd.total, 300);

    const customerAdd = await ok(`/customer/orders/${codCode}/addons`, {
      token: who.customer,
      body: { items: [{ id: who.item, qty: 2 }] },
    });
    assert.equal(customerAdd.addedDelta, 200);
    assert.equal(customerAdd.order.pieces, 5);
    assert.equal(customerAdd.order.bill.total, 500);
    assert.equal(customerAdd.order.cashDue, 500);
    assert.equal(customerAdd.order.addOns.length, 2);

    // Complete COD pickup with updated 5 pieces before taking next slot trip.
    await ok(`/driver/jobs/${codJob.id}/complete`, {
      token: who.driver,
      body: completion({ otp: (await orderOf(codCode)).pickupOtp, bags: 1, pieces: 5, weightKg: 2 }),
    });
    assert.equal((await orderOf(codCode)).pieces, 5);

    // 2. Prepaid online order: add-ons at arrival add exact balanceDue collected at delivery.
    const init = await ok('/customer/payments/initiate', {
      token: who.customer,
      body: {
        addressId: who.home,
        items: [{ id: who.item, qty: 1 }],
        shopId: who.shopId,
        pickupDay: TOMORROW,
        slot: SLOT,
        payment: 'online',
        pickupMethod: 'SELLER_PICKUP',
        returnMethod: 'SELLER_DELIVERY',
      },
    });
    const verified = await ok('/customer/payments/verify', {
      token: who.customer,
      body: {
        paymentSessionId: init.paymentSession.id,
        gatewayOrderId: init.paymentSession.gatewayOrderId,
        gatewayPaymentId: init.paymentSession.demoPaymentId,
        signature: init.paymentSession.demoSignature,
      },
    });
    const onlineCode = verified.order.code;
    const onlinePickup = await personalTrip(onlineCode, 'pickup');
    await ok(`/driver/jobs/${onlinePickup.id}/trip`, { token: who.driver, body: { status: 'arrived_at_pickup' } });

    const onSite = await ok(`/driver/jobs/${onlinePickup.id}/addons`, {
      token: who.driver,
      body: { items: [{ id: who.item, qty: 1 }] },
    });
    assert.equal(onSite.addedDelta, 100);
    assert.equal(onSite.cashDue, 100, 'online paid order collects only the add-on balance due');

    const storedOnline = await orderOf(onlineCode);
    assert.equal(storedOnline.total, 200);
    assert.equal(storedOnline.balanceDue, 100);
    assert.equal(storedOnline.pieces, 2);

    await ok(`/driver/jobs/${onlinePickup.id}/complete`, {
      token: who.driver,
      body: completion({ otp: storedOnline.pickupOtp, bags: 1, pieces: 2, weightKg: 1 }),
    });
    await step(onlineCode, 'receive');
    await step(onlineCode, 'wash');
    await step(onlineCode, 'ready');
    await chooseReturn(onlineCode, 'SELLER_DELIVERY');
    const delivJob = await personalTrip(onlineCode, 'delivery');
    const delivDetail = await ok(`/driver/jobs/${delivJob.id}`, { token: who.driver });
    assert.equal(delivDetail.job.payment.method, 'cod');
    assert.equal(delivDetail.job.payment.amount, 100, 'delivery driver collects only add-on balanceDue');

    await step(onlineCode, 'handover');
    await ok(`/driver/jobs/${delivJob.id}/complete`, {
      token: who.driver,
      body: completion({ otp: storedOnline.deliveryOtp, cashStatus: 'collected' }),
    });
    assert.equal((await orderOf(onlineCode)).stage, STAGE.DELIVERED);
  });

  it('prevents dispatch while a driver request/broadcast is open and lets seller undo mistaken self-delivery', async () => {
    const s = await getSettings();
    s.billing.driver = { pickupPerKm: 10, deliveryPerKm: 10, commissionRate: 0 };
    await s.save();

    const zoneDriver = await Driver.create({
      name: 'Delivery Recovery Zone Driver',
      phone: '9000000099',
      status: 'approved',
      online: true,
      location: { ...PIN, at: new Date() },
    });
    const zoneToken = await login(Session, { driver: zoneDriver._id });

    // Order reaches READY and customer chooses SELLER_DELIVERY.
    const code = await place('SELF_DROP_OFF', 'SELLER_DELIVERY');
    await step(code, 'dropoff', { otp: (await orderOf(code)).pickupOtp, pieces: 2 });
    await step(code, 'wash');
    await step(code, 'ready');
    await chooseReturn(code, 'SELLER_DELIVERY');

    // 1. Before asking any driver (`AWAITING_ESTIMATE`), seller accidentally marks `dispatch`.
    await step(code, 'dispatch');
    let order = await orderOf(code);
    assert.equal(order.shopDelivers, true);
    assert.equal(order.stage, STAGE.OUT_FOR_DELIVERY);
    assert.deepEqual(await actions(code), ['deliver', 'cancelDispatch']);

    // Seller undoes the mistaken dispatch (`cancelDispatch`) -> order returns cleanly to READY + driver flow.
    await step(code, 'cancelDispatch');
    order = await orderOf(code);
    assert.equal(order.shopDelivers, false);
    assert.equal(order.stage, STAGE.READY);
    assert.equal(order.returnAssignment.state, 'AWAITING_ESTIMATE');

    // 2. While personal window, personal offer, or broadcast is active, `dispatch` is blocked.
    await ok(`/seller/orders/${code}/return-assignment/estimate`, { token: who.seller, body: { minutes: 5 } });
    assert.ok(!(await actions(code)).includes('dispatch'), 'no dispatch during PERSONAL_WINDOW');
    const blockedInWindow = await call(`/seller/orders/${code}/advance`, { token: who.seller, body: { step: 'dispatch' } });
    assert.equal(blockedInWindow.status, 409);

    await ok(`/seller/orders/${code}/return-assignment/personal`, { token: who.seller, body: { linkId: who.linkId } });
    assert.ok(!(await actions(code)).includes('dispatch'), 'no dispatch while waiting on personal driver');
    const blockedOnOffer = await call(`/seller/orders/${code}/advance`, { token: who.seller, body: { step: 'dispatch' } });
    assert.equal(blockedOnOffer.status, 409);

    // Expire window and start zone broadcast -> driver still sees request, and `dispatch` is blocked while broadcasting.
    const offeredJob = await Job.findOne({ orderId: code, type: 'delivery', status: 'offered' });
    await ok(`/driver/jobs/${offeredJob.id}/decline`, { token: who.driver, method: 'POST' });
    await __assignment.expireWindow(code, { force: true, leg: 'delivery' });
    await ok(`/seller/orders/${code}/return-assignment/broadcast`, { token: who.seller, method: 'POST' });
    assert.ok(!(await actions(code)).includes('dispatch'), 'no dispatch while zone broadcast is active');
    const blockedInBroadcast = await call(`/seller/orders/${code}/advance`, { token: who.seller, body: { step: 'dispatch' } });
    assert.equal(blockedInBroadcast.status, 409);

    // Zone driver receives and accepts the delivery booking properly.
    const { requests } = await ok('/driver/requests', { token: zoneToken });
    const reqItem = requests.find((r) => r.booking === code && r.tripType === 'RETURN');
    assert.ok(reqItem, 'broadcast request is still available to zone driver');
    await ok(`/driver/requests/${reqItem.id}/accept`, { token: zoneToken, method: 'POST' });

    const assigned = await orderOf(code);
    assert.equal(assigned.stage, STAGE.OUT_FOR_DELIVERY);
    assert.equal(assigned.returnAssignment.state, 'DRIVER_ASSIGNED');
  });
});
