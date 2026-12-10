// A driver giving back an accepted pickup, retries after a lost connection, and a
// driver removed by a seller. Runs on a temporary in-memory database.
import { describe, it, before, after, beforeEach } from 'node:test';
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

const cancelJob = (job, token, reason = 'Vehicle broke down') => call(`/driver/jobs/${job.id}/cancel`, { token, body: { reason } });

/** A booking whose own driver has accepted it. */
async function acceptedBooking() {
  const order = await makeOrder(who.shop, 180);
  await estimate(order, 30);
  assert.equal((await assign(order, String(who.link._id))).status, 200);
  const job = await Job.findOne({ orderId: order.code, current: true });
  assert.equal((await call(`/driver/jobs/${job.id}/accept`, { token: who.driverToken, body: {} })).status, 200);
  return { order, job };
}

describe('Giving back an accepted pickup', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('driver_cancel_test'));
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

    who.shop = await Shop.create({ phone: '9000000060', ownerName: 'Asha', name: 'Asha Laundry', status: 'approved' });
    who.shopToken = await login(ShopSession, { shop: who.shop._id });
    who.driver = await Driver.create({ name: 'Ravi', phone: '9876500061', status: 'approved', online: true });
    who.driverToken = await login(Session, { driver: who.driver._id });
    who.second = await Driver.create({ name: 'Sunil', phone: '9876500062', status: 'approved', online: true });
    who.secondToken = await login(Session, { driver: who.second._id });
    who.link = await SellerDriverLink.create({ shop: who.shop._id, driver: who.driver._id, phone: who.driver.phone, name: 'Ravi', status: 'active' });
    who.link2 = await SellerDriverLink.create({ shop: who.shop._id, driver: who.second._id, phone: who.second.phone, name: 'Sunil', status: 'active' });
  });

  after(async () => {
    server.close();
    await mongoose.disconnect();
    await db.stop();
  });

  beforeEach(async () => {
    await JobEvent.deleteMany({ action: 'driver_cancelled' });
    await Settings.updateOne({ key: 'main' }, { 'assignment.driverCancelLimitPerDay': 3 });
  });

  it('returns the booking to the seller, who assigns someone else, with the reason on record', async () => {
    const { order, job } = await acceptedBooking();
    const res = await cancelJob(job, who.driverToken);
    assert.equal(res.status, 200);

    const after = await fresh(order);
    // The seller's own time is not over, so they are back in it and can pick another driver.
    assert.equal(after.assignment.state, 'PERSONAL_WINDOW');
    assert.equal(after.driver, null);
    assert.equal(after.stage, 0);
    assert.equal((await Job.findById(job._id)).status, 'cancelled');

    const events = await JobEvent.find({ orderCode: order.code }).sort({ at: 1 });
    const gave = events.find((e) => e.action === 'driver_cancelled');
    assert.equal(gave.note, 'Vehicle broke down');
    assert.equal(String(gave.actorId), String(who.driver._id));
    assert.ok(events.some((e) => e.action === 'job_cancelled'));

    // Scenario 17: the seller reassigns, to a different driver.
    assert.equal((await assign(order, String(who.link2._id))).status, 200);
    assert.equal(String((await fresh(order)).driver), String(who.second._id));
    assert.equal(await Job.countDocuments({ orderId: order.code, current: true }), 1);
  });

  it('asks for a reason, and only works on the driver’s own open pickup', async () => {
    const { job } = await acceptedBooking();
    assert.equal((await cancelJob(job, who.driverToken, 'no')).status, 400);
    assert.equal((await cancelJob(job, who.secondToken)).status, 404);
    assert.equal((await cancelJob(job, who.driverToken)).status, 200);
    // A second tap, or a retry after a lost reply, changes nothing.
    assert.equal((await cancelJob(job, who.driverToken)).status, 409);
    assert.equal(await JobEvent.countDocuments({ job: job._id, action: 'driver_cancelled' }), 1);
  });

  it('stops at the admin’s daily limit', async () => {
    await Settings.updateOne({ key: 'main' }, { 'assignment.driverCancelLimitPerDay': 1 });
    const first = await acceptedBooking();
    assert.equal((await cancelJob(first.job, who.driverToken)).status, 200);

    const second = await acceptedBooking();
    const blocked = await cancelJob(second.job, who.driverToken);
    assert.equal(blocked.status, 409);
    assert.match(blocked.data.error, /1 bookings a day/);
    // The booking is still theirs.
    assert.equal((await Job.findById(second.job._id)).status, 'assigned');
    assert.equal(String((await fresh(second.order)).driver), String(who.driver._id));

    await Settings.updateOne({ key: 'main' }, { 'assignment.driverCancelLimitPerDay': 0 });
    const off = await cancelJob(second.job, who.driverToken);
    assert.equal(off.status, 409);
    assert.match(off.data.error, /switched off/);
    await Job.updateOne({ _id: second.job._id }, { status: 'cancelled', current: false });
  });

  it('refuses once the clothes are picked up', async () => {
    const { order, job } = await acceptedBooking();
    await Order.updateOne({ _id: order._id }, { stage: 2 });
    const res = await cancelJob(job, who.driverToken);
    assert.equal(res.status, 409);
    assert.equal((await Job.findById(job._id)).status, 'assigned');
    await Job.updateOne({ _id: job._id }, { status: 'cancelled', current: false });
  });

  it('answers a repeated accept after a lost connection without a second job', async () => {
    const order = await makeOrder(who.shop, 180);
    await estimate(order, 30);
    await assign(order, String(who.link._id));
    const job = await Job.findOne({ orderId: order.code, current: true });
    const first = await call(`/driver/jobs/${job.id}/accept`, { token: who.driverToken, body: {} });
    // The reply never arrived, so the app tries again.
    const again = await call(`/driver/jobs/${job.id}/accept`, { token: who.driverToken, body: {} });
    assert.equal(first.status, 200);
    assert.equal(again.status, 409);
    assert.equal(await Job.countDocuments({ orderId: order.code, current: true }), 1);
    assert.equal((await fresh(order)).assignment.state, 'DRIVER_ASSIGNED');
    await Job.updateOne({ _id: job._id }, { status: 'cancelled', current: false });
  });

  it('keeps the booking and its history when a seller removes the driver', async () => {
    const { order, job } = await acceptedBooking();
    const removed = await call(`/seller/drivers/${who.link.id}`, { token: who.shopToken, method: 'DELETE' });
    assert.equal(removed.status, 200);

    // The driver account, the trip and every event on it are still there.
    assert.ok(await Driver.findById(who.driver._id));
    assert.equal((await Job.findById(job._id)).status, 'assigned');
    assert.equal(String((await fresh(order)).driver), String(who.driver._id));
    assert.ok((await JobEvent.countDocuments({ orderCode: order.code })) >= 2);

    // They can no longer be picked for new bookings.
    const next = await makeOrder(who.shop, 180);
    await estimate(next, 30);
    assert.equal((await assign(next, String(who.link._id))).status, 404);

    await Job.updateOne({ _id: job._id }, { status: 'cancelled', current: false });
    await SellerDriverLink.updateOne({ _id: who.link._id }, { status: 'active', endedAt: null });
  });

  it('never offers a booking that is already picked up as a new pickup job', async () => {
    const order = await makeOrder(who.shop, 180);
    await Order.updateOne({ _id: order._id }, { stage: 2, 'assignment.state': 'PERSONAL_ASSIGNMENT_EXPIRED' });
    const res = await call(`/seller/orders/${order.code}/assignment/broadcast`, { token: who.shopToken, body: {} });
    assert.ok(res.status >= 400 && res.status < 500, `expected a refusal, got ${res.status}`);
    assert.equal(await Job.countDocuments({ orderId: order.code }), 0);
    assert.equal((await assign(order, String(who.link._id))).status >= 400, true);
  });
});
