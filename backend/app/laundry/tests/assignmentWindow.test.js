// Seller-first assignment: the estimate and deadline, personal drivers, and the
// scheduler that closes the window. Runs on a temporary in-memory database.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.USE_MOCK_OTP = 'true';

import express from 'express';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;

import { notFound, errorHandler } from '../middleware/errors.js';
import { Shop, ShopSession } from '../models/Shop.js';
import { Driver } from '../models/Driver.js';
import { Session } from '../models/Session.js';
import { Order } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { JobEvent } from '../models/JobEvent.js';
import { AssignmentTask } from '../models/AssignmentTask.js';
import { SellerDriverLink } from '../models/SellerDriverLink.js';
import { Settings, getSettings } from '../models/Settings.js';
import * as assignment from '../services/assignment.js';
import { sha256 } from '../utils/otp.js';
import { dayKey } from '../utils/time.js';
import __mongodb_memory_server from 'mongodb-memory-server';
import __seller from '../routes/seller/index.js';
import __driver from '../routes/driver/index.js';
import * as __dispatch from '../services/dispatch.js';

let db;
let server;
let base;
const who = {};
let seq = 0;

async function call(url, { token, body, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body && { 'content-type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  const data = response.status === 204 ? null : await response.json();
  return { status: response.status, data };
}

async function login(Model, fields) {
  const token = crypto.randomBytes(24).toString('base64url');
  await Model.create({ ...fields, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3600_000) });
  return token;
}

const hhmm = (date) => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date)
    .reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return `${parts.hour}:${parts.minute}`;
};

/** A slot that starts `minutes` from now, added to the settings. Returns its id. */
async function slotIn(minutes) {
  const start = new Date(Date.now() + minutes * 60_000);
  const id = `t${(seq += 1)}`;
  await Settings.updateOne(
    { key: 'main' },
    { $push: { slots: { id, label: `Test ${id}`, start: hhmm(start), end: hhmm(new Date(start.getTime() + 60_000)), open: true } } },
  );
  return { id, day: dayKey(start) };
}

async function makeOrder(shop, minutes = 90) {
  const slot = await slotIn(minutes);
  seq += 1;
  return Order.create({
    code: `FF-T${seq}`,
    customer: new mongoose.Types.ObjectId(),
    customerName: 'Cust',
    phone: '9000000000',
    address: '1 Street',
    area: 'Area',
    service: 'Wash',
    pieces: 3,
    subtotal: 300,
    total: 300,
    payment: { method: 'cod' },
    pickupOtp: '1111',
    deliveryOtp: '2222',
    placedAt: new Date(),
    pickupDay: slot.day,
    pickupSlot: slot.id,
    shop: { id: shop._id, name: shop.name },
  });
}

const get = (order, token = who.shopToken) => call(`/seller/orders/${order.code}/assignment`, { token });
const estimate = (order, minutes, token = who.shopToken) =>
  call(`/seller/orders/${order.code}/assignment/estimate`, { token, body: { minutes } });
const assign = (order, linkId, token = who.shopToken) =>
  call(`/seller/orders/${order.code}/assignment/personal`, { token, body: { linkId } });
const fresh = (order) => Order.findById(order._id);

describe('Seller-first assignment', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('assignment_window_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    await getSettings();

    const app = express();
    app.use(express.json());
    app.use('/api/seller', __seller);
    app.use('/api/driver', __driver);
    app.use(notFound);
    app.use(errorHandler);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api`;

    who.shop = await Shop.create({ phone: '9000000020', ownerName: 'Asha', name: 'Asha Laundry', status: 'approved' });
    who.other = await Shop.create({ phone: '9000000021', ownerName: 'Bina', name: 'Bina Laundry', status: 'approved' });
    who.shopToken = await login(ShopSession, { shop: who.shop._id });
    who.otherToken = await login(ShopSession, { shop: who.other._id });

    who.driver = await Driver.create({ name: 'Ravi', phone: '9876500001', status: 'approved', online: true });
    who.driverToken = await login(Session, { driver: who.driver._id });
    who.link = await SellerDriverLink.create({
      shop: who.shop._id,
      driver: who.driver._id,
      phone: who.driver.phone,
      name: 'Ravi',
      status: 'active',
    });
  });

  after(async () => {
    server.close();
    await mongoose.disconnect();
    await db.stop();
  });

  it('starts every partner-shop booking waiting for the seller’s estimate', async () => {
    const order = await makeOrder(who.shop);
    assert.equal(order.assignment.state, 'AWAITING_ESTIMATE');
    const view = (await get(order)).data;
    assert.equal(view.canSetEstimate, true);
    assert.equal(view.canBroadcast, false);
    assert.equal(view.drivers.length, 1);
    assert.equal(view.drivers[0].eligible, true);
  });

  it('works out the deadline on the server and stores a persistent task', async () => {
    const order = await makeOrder(who.shop, 90);
    const before = Date.now();
    const { status, data } = await estimate(order, 45);
    assert.equal(status, 200);
    assert.equal(data.state, 'PERSONAL_WINDOW');
    const deadline = new Date(data.deadlineAt).getTime();
    assert.ok(Math.abs(deadline - (before + 45 * 60_000)) < 5_000);
    const task = await AssignmentTask.findOne({ orderCode: order.code });
    assert.equal(task.status, 'pending');
    assert.equal(task.runAt.getTime(), deadline);
  });

  it('refuses an estimate that leaves too little time before pickup', async () => {
    const order = await makeOrder(who.shop, 90); // 30 min buffer -> about 60 minutes of room
    const tooLong = await estimate(order, 90);
    assert.equal(tooLong.status, 400);
    assert.match(tooLong.data.error, /at most/);
    assert.equal((await estimate(order, 0)).status, 400);
    assert.equal((await fresh(order)).assignment.state, 'AWAITING_ESTIMATE');
  });

  it('closes the window at once when pickup is too close', async () => {
    const order = await makeOrder(who.shop, 10);
    const { data } = await estimate(order, 5);
    assert.equal(data.state, 'PERSONAL_ASSIGNMENT_EXPIRED');
    assert.equal(data.canBroadcast, true);
  });

  it('keeps one seller out of another seller’s bookings and drivers', async () => {
    const order = await makeOrder(who.shop);
    assert.equal((await get(order, who.otherToken)).status, 404);
    assert.equal((await estimate(order, 10, who.otherToken)).status, 404);
    const theirs = await makeOrder(who.other);
    // The driver is linked to the first shop only.
    assert.equal((await assign(theirs, String(who.link._id), who.otherToken)).status, 404);
  });

  it('assigns a personal driver, who then answers the request', async () => {
    const order = await makeOrder(who.shop, 120);
    await estimate(order, 30);
    const { status, data } = await assign(order, String(who.link._id));
    assert.equal(status, 200);
    assert.equal(data.state, 'PERSONAL_ASSIGNED');
    assert.equal(data.driver.type, 'personal');

    const job = await Job.findOne({ orderId: order.code });
    assert.equal(job.assignmentType, 'personal');
    assert.equal(job.status, 'offered');
    assert.equal(job.earning, 0);
    assert.ok(job.offerExpiresAt > new Date());
    assert.equal(String((await fresh(order)).driver), String(who.driver._id));

    // Nobody can be assigned twice, and the broadcast stays off.
    assert.equal((await assign(order, String(who.link._id))).status, 409);
    assert.equal((await get(order)).data.canBroadcast, false);

    const accepted = await call(`/driver/jobs/${job.id}/accept`, { token: who.driverToken, body: {} });
    assert.equal(accepted.status, 200);
    assert.equal((await fresh(order)).assignment.state, 'DRIVER_ASSIGNED');
    await Job.updateOne({ _id: job._id }, { status: 'done', current: false });
    await Order.updateOne({ _id: order._id }, { stage: 2 });
  });

  it('returns the booking to the seller when the driver declines', async () => {
    const order = await makeOrder(who.shop, 120);
    await estimate(order, 30);
    await assign(order, String(who.link._id));
    const job = await Job.findOne({ orderId: order.code });
    await call(`/driver/jobs/${job.id}/decline`, { token: who.driverToken, body: {} });

    const after = await fresh(order);
    assert.equal(after.assignment.state, 'PERSONAL_WINDOW'); // the deadline is still ahead
    assert.equal(after.driver, null);
    const view = (await get(order)).data;
    assert.equal(view.canAssignPersonal, true);
    assert.equal(view.driver, null);
    const events = (await JobEvent.find({ orderCode: order.code })).map((e) => e.action);
    assert.ok(events.includes('personal_assigned') && events.includes('job_declined') && events.includes('reopened'));
  });

  it('returns the booking when an unanswered request runs out', async () => {
    const order = await makeOrder(who.shop, 120);
    await estimate(order, 30);
    await assign(order, String(who.link._id));
    await Job.updateOne({ orderId: order.code }, { offerExpiresAt: new Date(Date.now() - 1000) });
    await __dispatch.tick();
    assert.equal((await Job.findOne({ orderId: order.code })).status, 'expired');
    assert.equal((await fresh(order)).assignment.state, 'PERSONAL_WINDOW');
  });

  it('only offers drivers who are verified, online and free at that time', async () => {
    const order = await makeOrder(who.shop, 120);
    await Driver.updateOne({ _id: who.driver._id }, { online: false });
    assert.equal((await assign(order, String(who.link._id))).status, 409);
    await Driver.updateOne({ _id: who.driver._id }, { online: true, status: 'blocked' });
    assert.equal((await assign(order, String(who.link._id))).status, 409);
    await Driver.updateOne({ _id: who.driver._id }, { status: 'approved' });

    // The same driver already has a pickup in this slot.
    const first = await makeOrder(who.shop, 150);
    await assign(first, String(who.link._id));
    const second = await makeOrder(who.shop, 150);
    await Order.updateOne({ _id: second._id }, { pickupSlot: first.pickupSlot, pickupDay: first.pickupDay });
    const res = await assign(second, String(who.link._id));
    assert.equal(res.status, 409);
    assert.match(res.data.error, /time slot/);
    await Job.updateMany({ orderId: first.code }, { status: 'cancelled', current: false });
  });

  it('expires the window when the deadline passes, once, even if run twice', async () => {
    const order = await makeOrder(who.shop, 120);
    await estimate(order, 30);
    const past = new Date(Date.now() - 1000);
    await Order.updateOne({ _id: order._id }, { 'assignment.personalDeadlineAt': past });
    await AssignmentTask.updateOne({ orderCode: order.code }, { runAt: past });

    await Promise.all([assignment.runDueTasks(), assignment.runDueTasks()]);
    await assignment.tick();
    const after = await fresh(order);
    assert.equal(after.assignment.state, 'PERSONAL_ASSIGNMENT_EXPIRED');
    assert.equal((await JobEvent.countDocuments({ orderCode: order.code, action: 'window_expired' })), 1);
    assert.equal((await AssignmentTask.findOne({ orderCode: order.code })).status, 'done');

    const view = (await get(order)).data;
    assert.equal(view.canBroadcast, true);
    assert.equal((await estimate(order, 10)).status, 409); // too late to start a new window
    assert.equal((await assign(order, String(who.link._id))).status, 200); // personal still allowed
  });

  it('expires an overdue window immediately when viewed by the seller', async () => {
    const order = await makeOrder(who.shop, 120);
    await estimate(order, 30);
    const past = new Date(Date.now() - 1000);
    await Order.updateOne({ _id: order._id }, { 'assignment.personalDeadlineAt': past });

    const view = (await get(order)).data;
    assert.equal(view.state, 'PERSONAL_ASSIGNMENT_EXPIRED');
    assert.equal(view.canBroadcast, true);
    assert.equal((await JobEvent.countDocuments({ orderCode: order.code, action: 'window_expired' })), 1);

    // The scheduler finishing later does not log a duplicate expiry.
    await assignment.runDueTasks();
    assert.equal((await JobEvent.countDocuments({ orderCode: order.code, action: 'window_expired' })), 1);
  });

  it('recovers a window whose task was lost, as after a restart', async () => {
    const order = await makeOrder(who.shop, 120);
    await estimate(order, 30);
    await AssignmentTask.deleteMany({ orderCode: order.code });
    await Order.updateOne({ _id: order._id }, { 'assignment.personalDeadlineAt': new Date(Date.now() - 1000) });
    await assignment.tick();
    assert.equal((await fresh(order)).assignment.state, 'PERSONAL_ASSIGNMENT_EXPIRED');
  });

  it('picks up a task whose worker died holding it', async () => {
    const order = await makeOrder(who.shop, 120);
    await estimate(order, 30);
    const past = new Date(Date.now() - 1000);
    await Order.updateOne({ _id: order._id }, { 'assignment.personalDeadlineAt': past });
    await AssignmentTask.updateOne({ orderCode: order.code }, { runAt: past, status: 'running', leaseUntil: past });
    await assignment.runDueTasks();
    assert.equal((await fresh(order)).assignment.state, 'PERSONAL_ASSIGNMENT_EXPIRED');
  });

  it('does not expire a booking that already has a driver', async () => {
    const order = await makeOrder(who.shop, 120);
    await estimate(order, 30);
    await assign(order, String(who.link._id));
    const past = new Date(Date.now() - 1000);
    await Order.updateOne({ _id: order._id }, { 'assignment.personalDeadlineAt': past });
    await AssignmentTask.updateOne({ orderCode: order.code }, { runAt: past, status: 'pending' });
    await assignment.runDueTasks();
    assert.equal((await fresh(order)).assignment.state, 'PERSONAL_ASSIGNED');
  });

  it('expires a booking whose seller never sent an estimate', async () => {
    const order = await makeOrder(who.shop, 20); // inside the 30-minute buffer already
    await assignment.reconcile();
    assert.equal((await fresh(order)).assignment.state, 'PERSONAL_ASSIGNMENT_EXPIRED');
  });

  it('puts a booking back with the seller if its driver’s job vanishes', async () => {
    const order = await makeOrder(who.shop, 120);
    await estimate(order, 30);
    await assign(order, String(who.link._id));
    await Job.updateMany({ orderId: order.code }, { status: 'cancelled', current: false }); // e.g. an admin
    await assignment.reconcile();
    assert.equal((await fresh(order)).assignment.state, 'PERSONAL_WINDOW');
  });

  it('shortens the deadline when the pickup slot moves closer', async () => {
    const order = await makeOrder(who.shop, 120);
    await estimate(order, 80); // room is about 90 minutes
    const moved = await slotIn(60);
    await Order.updateOne({ _id: order._id }, { pickupSlot: moved.id, pickupDay: moved.day });
    await assignment.recalculate(await fresh(order));
    const after = await fresh(order);
    const latest = Date.now() + 30 * 60_000; // 60 minutes out, minus the 30-minute buffer
    assert.ok(after.assignment.personalDeadlineAt.getTime() <= latest + 5_000);
    assert.equal((await AssignmentTask.findOne({ orderCode: order.code })).runAt.getTime(), after.assignment.personalDeadlineAt.getTime());
    assert.equal(after.assignment.state, 'PERSONAL_WINDOW');
  });

  it('cancels the task and the driver’s request when the booking is cancelled', async () => {
    const order = await makeOrder(who.shop, 120);
    await estimate(order, 30);
    await assign(order, String(who.link._id));
    const res = await call(`/seller/orders/${order.code}/reject`, { token: who.shopToken, body: { reason: 'Closed today' } });
    assert.equal(res.status, 204);
    assert.equal((await AssignmentTask.findOne({ orderCode: order.code })).status, 'cancelled');
    assert.equal((await Job.findOne({ orderId: order.code })).status, 'cancelled');
    assert.equal((await assign(order, String(who.link._id))).status, 409);
  });

  it('leaves older bookings and general bookings alone', async () => {
    const order = await Order.create({
      ...(await makeOrder(who.shop)).toObject({ depopulate: true }),
      _id: undefined,
      code: 'FF-OLD1',
      assignment: undefined,
      shop: undefined,
    });
    assert.equal(order.assignment, undefined);
    assert.equal((await get(order)).status, 404);
  });
});
