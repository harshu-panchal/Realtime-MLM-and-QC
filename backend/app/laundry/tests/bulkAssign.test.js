// Bulk-assigning many bookings' pickup to one personal driver at once, routed
// out from the shop. Runs on a temporary in-memory database.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

process.env.USE_MOCK_OTP = 'true';
process.env.LAUNDRY_UPLOAD_DIR = path.join(os.tmpdir(), `laundry-bulk-${process.pid}`);

import express from 'express';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;

import { notFound, errorHandler } from '../middleware/errors.js';
import { Shop, ShopSession } from '../models/Shop.js';
import { Driver } from '../models/Driver.js';
import { Session } from '../models/Session.js';
import { Order } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { SellerDriverLink } from '../models/SellerDriverLink.js';
import { Settings, getSettings } from '../models/Settings.js';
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
  const isForm = body instanceof FormData;
  const response = await fetch(`${base}${url}`, {
    method,
    headers: {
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

const PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
function completion(fields) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  form.append('photo', new Blob([PHOTO], { type: 'image/jpeg' }), 'photo.jpg');
  return form;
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

async function slotIn(minutes) {
  const start = new Date(Date.now() + minutes * 60_000);
  const id = `b${(seq += 1)}`;
  await Settings.updateOne(
    { key: 'main' },
    { $push: { slots: { id, label: `Test ${id}`, start: hhmm(start), end: hhmm(new Date(start.getTime() + 60_000)), open: true } } },
  );
  return { id, day: dayKey(start) };
}

/** `offset` moves the customer a little further north each time, so each order
 * sits at a known, increasing distance from the shop at (0, 0). */
async function makeOrder(shop, offset, minutes = 90) {
  const slot = await slotIn(minutes);
  return makeOrderInSlot(shop, offset, slot);
}

/** Like `makeOrder`, but placed into a slot the caller already created, so
 * several orders can share the exact same day and time slot. */
async function makeOrderInSlot(shop, offset, slot) {
  seq += 1;
  return Order.create({
    code: `FF-B${seq}`,
    customer: new mongoose.Types.ObjectId(),
    customerName: 'Cust',
    phone: '9000000000',
    address: '1 Street',
    area: 'Area',
    location: { lat: offset, lng: 0 },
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
    shop: { id: shop._id, name: shop.name, lat: 0, lng: 0 },
  });
}

const bulkAssign = (codes, linkId, token = who.shopToken) =>
  call('/seller/orders/assignment/bulk-personal', { token, body: { codes, linkId, leg: 'pickup' } });
const fresh = (order) => Order.findById(order._id);

describe('Bulk assign', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('bulk_assign_test'));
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

    who.shop = await Shop.create({
      phone: '9000000030',
      ownerName: 'Asha',
      name: 'Asha Laundry',
      status: 'approved',
      location: { lat: 0, lng: 0 },
    });
    who.shopToken = await login(ShopSession, { shop: who.shop._id });

    who.driver = await Driver.create({ name: 'Ravi', phone: '9876500002', status: 'approved', online: true });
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

  it('assigns every booking to the chosen driver, nearest to the shop first', async () => {
    // Placed far-then-near, so a correct route reorders them, not just echoes the input.
    const far = await makeOrder(who.shop, 0.09);
    const near = await makeOrder(who.shop, 0.01);

    const { status, data } = await bulkAssign([far.code, near.code], who.link.id);
    assert.equal(status, 200);
    assert.deepEqual(data.route, [near.code, far.code]);
    assert.deepEqual(
      data.results.map((r) => r.ok),
      [true, true],
    );

    const [farAfter, nearAfter] = await Promise.all([fresh(far), fresh(near)]);
    assert.equal(farAfter.assignment.state, 'PERSONAL_ASSIGNED');
    assert.equal(nearAfter.assignment.state, 'PERSONAL_ASSIGNED');
  });

  it('assigns two bookings in the same time slot to one driver without a false conflict', async () => {
    // Its own driver, so these jobs don't eat into the shared driver's
    // active-booking budget used by the other tests in this file.
    const driver = await Driver.create({ name: 'Sejal', phone: '9876500003', status: 'approved', online: true });
    const link = await SellerDriverLink.create({
      shop: who.shop._id,
      driver: driver._id,
      phone: driver.phone,
      name: 'Sejal',
      status: 'active',
    });
    const slot = await slotIn(90);
    const first = await makeOrderInSlot(who.shop, 0.01, slot);
    const second = await makeOrderInSlot(who.shop, 0.02, slot);

    const { status, data } = await bulkAssign([first.code, second.code], link.id);
    assert.equal(status, 200);
    assert.deepEqual(
      data.results.map((r) => r.ok),
      [true, true],
    );

    const [firstAfter, secondAfter] = await Promise.all([fresh(first), fresh(second)]);
    assert.equal(firstAfter.assignment.state, 'PERSONAL_ASSIGNED');
    assert.equal(secondAfter.assignment.state, 'PERSONAL_ASSIGNED');
  });

  it('reports a per-booking failure without failing the rest', async () => {
    const order = await makeOrder(who.shop, 0.02);
    const { data } = await bulkAssign([order.code, 'NOPE'], who.link.id);
    const byCode = Object.fromEntries(data.results.map((r) => [r.code, r]));
    assert.equal(byCode[order.code].ok, true);
    assert.equal(byCode.NOPE.ok, false);
  });

  it('keeps the driver from skipping ahead to a later stop before the current one is picked up', async () => {
    const first = await makeOrder(who.shop, 0.01);
    const second = await makeOrder(who.shop, 0.02);
    const { data } = await bulkAssign([first.code, second.code], who.link.id);
    assert.deepEqual(data.route, [first.code, second.code]);

    const jobOf = (order) => Job.findOne({ orderId: order.code, current: true });
    const firstJob = await jobOf(first);
    const secondJob = await jobOf(second);
    assert.equal(firstJob.route.seq, 1);
    assert.equal(secondJob.route.seq, 2);
    assert.equal(firstJob.route.id, secondJob.route.id);

    await ok(`/driver/jobs/${firstJob.id}/accept`, { token: who.driverToken, method: 'POST' });
    await ok(`/driver/jobs/${secondJob.id}/accept`, { token: who.driverToken, method: 'POST' });

    // Stop 2 cannot move before stop 1's clothes are collected.
    const blocked = await call(`/driver/jobs/${secondJob.id}/trip`, {
      token: who.driverToken,
      body: { status: 'heading_to_pickup' },
    });
    assert.equal(blocked.status, 409);
    assert.match(blocked.data.error, /stop 1/i);

    // Stop 1 itself is never blocked by its own route.
    await ok(`/driver/jobs/${firstJob.id}/trip`, { token: who.driverToken, body: { status: 'heading_to_pickup' } });
    await ok(`/driver/jobs/${firstJob.id}/trip`, { token: who.driverToken, body: { status: 'arrived_at_pickup' } });
    await ok(`/driver/jobs/${firstJob.id}/complete`, {
      token: who.driverToken,
      body: completion({ otp: '1111', bags: 1, pieces: 3, weightKg: 1 }),
    });

    // Now that stop 1 is picked up, stop 2 may proceed.
    await ok(`/driver/jobs/${secondJob.id}/trip`, { token: who.driverToken, body: { status: 'heading_to_pickup' } });
  });
});
