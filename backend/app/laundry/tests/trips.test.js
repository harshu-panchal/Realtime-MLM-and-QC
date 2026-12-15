// The standard trip lifecycle, its audit trail, and the typed notifications with
// deep links that it sends. Runs on a temporary in-memory database.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

process.env.USE_MOCK_OTP = 'true';
process.env.ADMIN_GATEWAY_KEY = crypto.randomBytes(32).toString('hex');
process.env.LAUNDRY_UPLOAD_DIR = path.join(os.tmpdir(), `laundry-trips-${process.pid}`);

import express from 'express';
import { mainApiGateway } from './helpers/mainApiGateway.js';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;

import { notFound, errorHandler } from '../middleware/errors.js';
import { Shop, ShopSession } from '../models/Shop.js';
import { Driver } from '../models/Driver.js';
import { Session } from '../models/Session.js';
import { Order, STAGE } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { JobEvent } from '../models/JobEvent.js';
import { PushToken } from '../models/PushToken.js';
import { Settings, getSettings } from '../models/Settings.js';
import * as orders from '../services/orders.js';
import * as notifier from '../services/notifier.js';
import * as notifications from '../services/notifications.js';
import * as push from '../services/push.js';
import { sha256 } from '../utils/otp.js';
import { dayKey } from '../utils/time.js';
import __mongodb_memory_server from 'mongodb-memory-server';
import __seller from '../routes/seller/index.js';
import __driver from '../routes/driver/index.js';
import __admin from '../routes/admin/index.js';
import __customer from '../routes/customer/index.js';
import __jobs from '../routes/driver/jobs.js';

const PIN = { lat: 22.7533, lng: 75.8937 };
const PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const ADMIN = { 'x-gateway-key': process.env.ADMIN_GATEWAY_KEY, 'x-gateway-role': 'admin', 'x-admin-email': 'ops@example.com' };

let db;
let server;
let base;
let seq = 0;
const who = {};
const sent = [];

async function call(url, { token, body, headers = {}, method = body ? 'POST' : 'GET' } = {}) {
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

async function makeOrder() {
  seq += 1;
  const customer = new mongoose.Types.ObjectId();
  await PushToken.create({ audience: 'customer', owner: customer, token: `cus-${seq}-${'x'.repeat(30)}` });
  return Order.create({
    code: `FF-T${seq}`,
    customer,
    customerName: 'Tara',
    phone: '9123456789',
    address: '7 Lane',
    area: 'Vijay Nagar',
    location: PIN,
    service: 'Wash',
    pieces: 3,
    subtotal: 300,
    total: 300,
    payment: { method: 'cod' },
    pickupOtp: '1111',
    deliveryOtp: '2222',
    placedAt: new Date(),
    pickupDay: dayKey(),
    shop: { id: who.shop._id, name: who.shop.name, lat: PIN.lat + 0.01, lng: PIN.lng },
  });
}

let phone = 9700000000;
async function makeDriver() {
  const number = (phone += 1);
  const driver = await Driver.create({
    name: `Driver ${number}`,
    phone: String(number),
    status: 'approved',
    online: true,
    location: { ...PIN, at: new Date() },
  });
  const token = await login(Session, { driver: driver._id });
  await PushToken.create({ audience: 'driver', owner: driver._id, token: `drv-${number}-${'x'.repeat(30)}` });
  return { driver, token };
}

/** Offers the order's next trip to the driver, who accepts it. */
async function acceptedTrip(order, { driver, token }) {
  await orders.assignDriver(await Order.findById(order._id), driver, { distanceKm: 3 });
  const job = await Job.findOne({ orderId: order.code, current: true, status: 'offered' });
  await ok(`/driver/jobs/${job.id}/accept`, { token, method: 'POST' });
  return job;
}

const step = (job, status, token, extra = {}) => call(`/driver/jobs/${job.id}/trip`, { token, body: { status, ...extra } });
const shopStep = (order, name) => ok(`/seller/orders/${order.code}/advance`, { token: who.shopToken, body: { step: name } });
const tripOf = async (job) => (await Job.findById(job._id)).tripStatus;
const trail = async (order, leg) =>
  (await ok(`/admin/assignments/history/${order.code}${leg ? `?leg=${leg}` : ''}`, { headers: ADMIN })).events.filter(
    (e) => e.kind === 'trip',
  );
const typesSent = () => sent.map((m) => m.data.type);
const messageOf = (type) => sent.find((m) => m.data.type === type);

describe('Trip lifecycle', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('trips_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    await getSettings();
    await Settings.updateOne({ key: 'main' }, { 'billing.driver.pickupPerKm': 10, 'billing.driver.deliveryPerKm': 10 });
    push.setTransport(async (message) => {
      sent.push(message);
      return { successCount: message.tokens.length, failureCount: 0, responses: message.tokens.map(() => ({})) };
    });

    const app = express();
    app.use(express.json());
    app.use(mainApiGateway);
    app.use('/api/seller', __seller);
    app.use('/api/driver', __driver);
    app.use('/api/admin', __admin);
    app.use('/api/customer', __customer);
    app.use(notFound);
    app.use(errorHandler);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api`;

    who.shop = await Shop.create({ phone: '9000000050', ownerName: 'Asha', name: 'Asha Laundry', status: 'approved' });
    who.shopToken = await login(ShopSession, { shop: who.shop._id });
    await PushToken.create({ audience: 'shop', owner: who.shop._id, token: `shop-${'x'.repeat(30)}` });
  });

  after(async () => {
    server.close();
    await mongoose.disconnect();
    await db.stop();
  });

  beforeEach(async () => {
    await Settings.updateOne({ key: 'main' }, { 'autoNotifications.tripUpdates': true, 'autoNotifications.driverAssignment': true });
    await notifier.baseline(); // earlier tests' changes are not announced again
    sent.length = 0;
  });

  it('runs a pickup from offer to the shop, recording every step and who took it', async () => {
    const order = await makeOrder();
    const d = await makeDriver();
    const job = await acceptedTrip(order, d);
    assert.equal(await tripOf(job), 'accepted');

    const moved = await step(job, 'heading_to_pickup', d.token, { lat: 22.75, lng: 75.89 });
    assert.equal(moved.status, 200);
    assert.equal(moved.data.job.trip.status, 'heading_to_pickup');
    assert.equal(moved.data.job.trip.label, 'On the way to the customer');
    assert.deepEqual(moved.data.job.trip.steps.map((s) => s.status), ['arrived_at_pickup']);
    assert.equal((await step(job, 'arrived_at_pickup', d.token)).status, 200);

    await ok(`/driver/jobs/${job.id}/complete`, { token: d.token, body: completion({ otp: '1111', bags: 1, pieces: 3, weightKg: 1 }) });
    assert.equal(await tripOf(job), 'picked_up');
    assert.equal((await Job.findById(job._id)).status, 'done', 'pay and stats still see a finished pickup');
    assert.equal((await Order.findById(order._id)).stage, STAGE.PICKED_UP);

    // The clothes are still with the driver, so the trip stays on their dashboard.
    const dash = await ok('/driver/jobs/dashboard', { token: d.token });
    assert.deepEqual(dash.toShop.map((j) => j.id), [job.id]);
    assert.equal((await step(job, 'heading_to_drop', d.token)).status, 200);
    assert.equal((await step(job, 'arrived_at_drop', d.token)).status, 200);

    await shopStep(order, 'receive');
    assert.equal(await tripOf(job), 'completed');
    assert.deepEqual((await ok('/driver/jobs/dashboard', { token: d.token })).toShop, []);

    const rows = await trail(order, 'pickup');
    assert.deepEqual(
      rows.map((e) => [e.from, e.to, e.actor]),
      [
        [null, 'offered', 'system'],
        ['offered', 'accepted', 'driver'],
        ['accepted', 'heading_to_pickup', 'driver'],
        ['heading_to_pickup', 'arrived_at_pickup', 'driver'],
        ['arrived_at_pickup', 'picked_up', 'driver'],
        ['picked_up', 'heading_to_drop', 'driver'],
        ['heading_to_drop', 'arrived_at_drop', 'driver'],
        ['arrived_at_drop', 'completed', 'seller'],
      ],
    );
    assert.deepEqual(rows[2].location, { lat: 22.75, lng: 75.89 }, 'the position the driver sent');
    assert.deepEqual(rows[3].location, { lat: PIN.lat, lng: PIN.lng }, 'else the driver’s last live position');
    assert.equal(rows[1].driver.name, d.driver.name);
    assert.equal(rows[7].actorId, who.shop.id);
    assert.equal(rows.at(-1).label, 'Handed to the shop');
    assert.deepEqual(
      (await Job.findById(job._id)).tripTimes.map((t) => t.status),
      rows.map((e) => e.to),
      'the job keeps its own timeline',
    );
  });

  it('runs a delivery: the shop’s hand-over collects, the customer’s OTP completes', async () => {
    const order = await makeOrder();
    await Order.updateOne({ _id: order._id }, { stage: STAGE.READY, shopReceivedAt: new Date() });
    const d = await makeDriver();
    const job = await acceptedTrip(order, d);
    assert.equal(job.type, 'delivery');

    assert.equal((await step(job, 'heading_to_pickup', d.token)).data.job.trip.label, 'On the way to the shop');
    const early = await step(job, 'heading_to_drop', d.token);
    assert.equal(early.status, 409, 'cannot leave for the customer without the clothes');
    assert.match(early.data.error, /shop to confirm/);

    await shopStep(order, 'handover');
    assert.equal(await tripOf(job), 'picked_up');
    assert.equal((await step(job, 'heading_to_drop', d.token)).status, 200);
    assert.equal((await step(job, 'arrived_at_drop', d.token)).status, 200);
    await ok(`/driver/jobs/${job.id}/complete`, { token: d.token, body: completion({ otp: '2222', cashStatus: 'collected' }) });

    assert.equal(await tripOf(job), 'completed');
    assert.equal((await Order.findById(order._id)).stage, STAGE.DELIVERED);
    const rows = await trail(order, 'delivery');
    assert.deepEqual(
      rows.map((e) => e.to),
      ['offered', 'accepted', 'heading_to_pickup', 'picked_up', 'heading_to_drop', 'arrived_at_drop', 'completed'],
    );
    assert.equal(rows.find((e) => e.to === 'picked_up').actor, 'seller');
    assert.equal(rows.at(-1).label, 'Delivered');
  });

  it('only moves forward, and only on the driver’s own open trip', async () => {
    const order = await makeOrder();
    const d = await makeDriver();
    const other = await makeDriver();
    const job = await acceptedTrip(order, d);

    assert.equal((await step(job, 'arrived_at_pickup', d.token)).status, 200, 'optional steps can be skipped');
    const back = await step(job, 'heading_to_pickup', d.token);
    assert.equal(back.status, 409);
    assert.match(back.data.error, /already past/);
    assert.equal((await step(job, 'arrived_at_drop', d.token)).status, 409, 'not before the OTP');
    assert.equal((await step(job, 'completed', d.token)).status, 400, 'the driver never sets completed');
    assert.equal((await step(job, 'nonsense', d.token)).status, 400);
    assert.equal((await step(job, 'heading_to_pickup', other.token)).status, 404, 'another driver’s trip');

    await call(`/driver/jobs/${job.id}/missed`, { token: d.token, body: { reason: 'Customer unavailable' } });
    assert.equal(await tripOf(job), 'missed');
    assert.equal((await step(job, 'heading_to_drop', d.token)).status, 409, 'an ended trip stays ended');
    const missed = (await trail(order)).at(-1);
    assert.deepEqual([missed.to, missed.actor, missed.note], ['missed', 'driver', 'Customer unavailable']);
  });

  it('lets only one of two simultaneous taps through', async () => {
    const order = await makeOrder();
    const d = await makeDriver();
    const job = await acceptedTrip(order, d);
    const results = await Promise.all([1, 2, 3].map(() => step(job, 'heading_to_pickup', d.token)));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
    assert.equal(await JobEvent.countDocuments({ job: job._id, to: 'heading_to_pickup' }), 1);
  });

  it('records who cancelled a trip, and tells the driver', async () => {
    const order = await makeOrder();
    const d = await makeDriver();
    const job = await acceptedTrip(order, d);
    const next = await makeDriver();
    // An admin hands the pickup to someone else.
    const res = await call(`/admin/orders/${order.code}/assign`, { headers: ADMIN, body: { driverId: next.driver.id, distanceKm: 3 } });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.equal(await tripOf(job), 'cancelled');
    const cancelled = (await trail(order)).find((e) => e.to === 'cancelled');
    assert.deepEqual([cancelled.actor, cancelled.note], ['admin', 'ops@example.com']);

    await notifier.tick();
    const message = messageOf('trip.cancelled');
    assert.ok(message, `sent: ${typesSent()}`);
    assert.equal(message.data.link, `/driver/jobs/${job.id}`);
    assert.equal(message.data.jobId, job.id);
    assert.ok(message.tokens[0].startsWith(`drv-${d.driver.phone}`));
    const offered = sent.find((m) => m.data.type === 'trip.offered');
    assert.ok(offered.tokens[0].startsWith(`drv-${next.driver.phone}`), 'the new driver is offered it');
  });

  it('works on trips from before statuses were tracked', async () => {
    const order = await makeOrder();
    const d = await makeDriver();
    const job = await acceptedTrip(order, d);
    await Job.updateOne({ _id: job._id }, { $unset: { tripStatus: 1, tripTimes: 1 } });
    const res = await step(job, 'heading_to_pickup', d.token);
    assert.equal(res.status, 200);
    const row = (await trail(order)).at(-1);
    assert.deepEqual([row.from, row.to], ['accepted', 'heading_to_pickup']);
  });

  it('tells the customer and the shop where the driver is, each with a deep link, once', async () => {
    const order = await makeOrder();
    const d = await makeDriver();
    const job = await acceptedTrip(order, d);
    await step(job, 'heading_to_pickup', d.token);
    await step(job, 'arrived_at_pickup', d.token);
    await ok(`/driver/jobs/${job.id}/complete`, { token: d.token, body: completion({ otp: '1111', bags: 1, pieces: 3, weightKg: 1 }) });
    await step(job, 'arrived_at_drop', d.token);
    await notifier.tick();

    const onWay = messageOf('trip.driver_on_the_way');
    assert.ok(onWay, `sent: ${typesSent()}`);
    assert.equal(onWay.data.link, `/laundry/orders/${order.code}`);
    assert.equal(onWay.data.orderCode, order.code);
    assert.ok(onWay.tokens[0].startsWith('cus-'));
    assert.match(onWay.notification.body, new RegExp(d.driver.name));
    assert.ok(messageOf('trip.driver_arrived'));

    const atShop = messageOf('trip.driver_at_shop');
    assert.ok(atShop.tokens[0].startsWith('shop-'));
    assert.equal(atShop.data.link, `/laundaryseller/orders/${order.code}`);
    assert.match(atShop.notification.body, /Confirm you received them/);
    assert.ok(messageOf('assignment.driver_accepted') === undefined, 'admin-assigned trips do not use seller assignment');

    // Every message is a known type, and each has the link its type promises.
    for (const message of sent) {
      const spec = notifications.TYPES[message.data.type];
      assert.ok(spec, `untyped message ${message.notification.title}`);
      const pattern = notifications.PATTERNS[spec.link].replace(/:(code|id)$/, '');
      assert.ok(message.data.link.startsWith(pattern), `${message.data.type} -> ${message.data.link}`);
    }

    const count = sent.length;
    await notifier.tick();
    assert.equal(sent.length, count, 'nothing is announced twice');
  });

  it('respects the admin’s trip updates switch', async () => {
    await Settings.updateOne({ key: 'main' }, { 'autoNotifications.tripUpdates': false });
    const order = await makeOrder();
    const d = await makeDriver();
    const job = await acceptedTrip(order, d);
    await step(job, 'heading_to_pickup', d.token);
    await notifier.tick();
    assert.ok(!typesSent().includes('trip.driver_on_the_way'));
    assert.ok(typesSent().includes('order.new'), 'other types are unaffected');

    const list = await ok('/admin/notifications', { headers: ADMIN });
    assert.ok(list.automatic.some((s) => s.id === 'tripUpdates' && s.enabled === false));
    const arrived = list.types.find((t) => t.type === 'trip.driver_arrived');
    assert.deepEqual(arrived, {
      type: 'trip.driver_arrived',
      audience: 'customer',
      label: 'Driver arrived at the customer',
      setting: 'tripUpdates',
      link: '/laundry/orders/:code',
    });
  });

  it('shows the trip to the customer and the seller', async () => {
    const order = await makeOrder();
    const d = await makeDriver();
    const job = await acceptedTrip(order, d);
    await step(job, 'heading_to_pickup', d.token);

    const view = await ok(`/seller/orders/${order.code}/assignment`, { token: who.shopToken });
    assert.deepEqual(view.driver.trip, { status: 'heading_to_pickup', label: 'On the way to the customer' });

    const detail = await ok(`/driver/jobs/${job.id}`, { token: d.token });
    assert.deepEqual(detail.job.trip.timeline.map((t) => t.status), ['offered', 'accepted', 'heading_to_pickup']);
    assert.ok(!JSON.stringify(detail.job.trip).includes('lat'), 'positions stay in the admin trail');
  });

  it('distinguishes real OTP lockouts from closed/missing jobs without lying about a 1-minute lock', async () => {
    const driverJobs = __jobs;
    assert.equal(driverJobs.lockMinutesLeft(null), 0);
    assert.equal(driverJobs.lockMinutesLeft(new Date(Date.now() - 1000)), 0);
    assert.equal(driverJobs.lockMinutesLeft(new Date(Date.now() + 5 * 60_000)), 5);

    const order = await makeOrder();
    const d = await makeDriver();
    const job = await acceptedTrip(order, d);

    // Job closed mid-flight: direct checkCustomerOtp and HTTP /complete both report 409 instead of a 1-minute lockout.
    await Job.updateOne({ _id: job._id }, { status: 'cancelled' });
    await assert.rejects(
      driverJobs.checkCustomerOtp({ params: { id: job.id }, driver: d.driver }, '1111'),
      (err) => err.status === 409 && err.message === 'This job is not open any more',
    );
    const closedHttp = await call(`/driver/jobs/${job.id}/complete`, {
      token: d.token,
      body: completion({ otp: '1111', bags: 1, pieces: 3, weightKg: 1 }),
    });
    assert.equal(closedHttp.status, 409);
    assert.equal(closedHttp.data.error, 'This job is not open any more');

    // Missing job returns 404, not a fake 1-minute lockout.
    await assert.rejects(
      driverJobs.checkCustomerOtp({ params: { id: String(new mongoose.Types.ObjectId()) }, driver: d.driver }, '1111'),
      (err) => err.status === 404 && err.message === 'Job not found',
    );

    // Reopen as assigned and verify real 5-attempt lockout works and resets after lock expires.
    await Job.updateOne({ _id: job._id }, { status: 'assigned', otpAttempts: 0, otpLockedUntil: null });
    for (let i = 0; i < 4; i += 1) {
      const bad = await call(`/driver/jobs/${job.id}/complete`, {
        token: d.token,
        body: completion({ otp: '9999', bags: 1, pieces: 3, weightKg: 1 }),
      });
      assert.equal(bad.status, 400);
    }
    const locked = await call(`/driver/jobs/${job.id}/complete`, {
      token: d.token,
      body: completion({ otp: '9999', bags: 1, pieces: 3, weightKg: 1 }),
    });
    assert.equal(locked.status, 429);
    assert.match(locked.data.error, /15 minutes/);

    const stillLocked = await call(`/driver/jobs/${job.id}/complete`, {
      token: d.token,
      body: completion({ otp: '1111', bags: 1, pieces: 3, weightKg: 1 }),
    });
    assert.equal(stillLocked.status, 429);
    assert.match(stillLocked.data.error, /1[45] minutes/);

    // Once the lock expires, the correct OTP completes the job.
    await Job.updateOne({ _id: job._id }, { otpLockedUntil: new Date(Date.now() - 1000) });
    const done = await call(`/driver/jobs/${job.id}/complete`, {
      token: d.token,
      body: completion({ otp: '1111', bags: 1, pieces: 3, weightKg: 1 }),
    });
    assert.equal(done.status, 200);
    assert.equal(done.data.job.status, 'done');
  });

  it('includes shopDistanceKm on offered jobs in dashboard and job details', async () => {
    const order = await makeOrder();
    const d = await makeDriver();
    await orders.assignDriver(await Order.findById(order._id), d.driver, { distanceKm: 3 });

    const dash = await ok('/driver/jobs/dashboard', { token: d.token });
    assert.ok(dash.offer);
    assert.ok(dash.offer.shopDistanceKm > 0, `expected positive offer.shopDistanceKm, got ${dash.offer.shopDistanceKm}`);

    const detail = await ok(`/driver/jobs/${dash.offer.id}`, { token: d.token });
    assert.equal(detail.job.shopDistanceKm, dash.offer.shopDistanceKm);
  });
});
