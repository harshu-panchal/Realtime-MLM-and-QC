// Zone broadcast: who is asked, who wins, and what happens when nobody takes it.
// Runs on a temporary in-memory database.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.USE_MOCK_OTP = 'true';
process.env.ADMIN_GATEWAY_KEY = crypto.randomBytes(32).toString('hex');

import express from 'express';
import { mainApiGateway } from './helpers/mainApiGateway.js';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;

import { notFound, errorHandler } from '../middleware/errors.js';
import { Shop, ShopSession } from '../models/Shop.js';
import { Driver } from '../models/Driver.js';
import { Session } from '../models/Session.js';
import { Zone } from '../models/Zone.js';
import { Order } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { PushToken } from '../models/PushToken.js';
import { ZoneBroadcast } from '../models/ZoneBroadcast.js';
import { AssignmentTask } from '../models/AssignmentTask.js';
import { SellerDriverLink } from '../models/SellerDriverLink.js';
import { Settings, getSettings } from '../models/Settings.js';
import * as assignment from '../services/assignment.js';
import * as broadcast from '../services/broadcast.js';
import * as push from '../services/push.js';
import { sha256 } from '../utils/otp.js';
import { dayKey } from '../utils/time.js';
import __mongodb_memory_server from 'mongodb-memory-server';
import __seller from '../routes/seller/index.js';
import __driver from '../routes/driver/index.js';
import __admin from '../routes/admin/index.js';

const PIN = { lat: 22.7533, lng: 75.8937 };
let db;
let server;
let base;
let seq = 0;
const who = {};
const sent = [];

async function call(url, { token, body, headers = {}, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: { ...headers, ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) },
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
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date)
    .reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  return `${p.hour}:${p.minute}`;
};

async function slotIn(minutes) {
  const start = new Date(Date.now() + minutes * 60_000);
  const id = `b${(seq += 1)}`;
  await Settings.updateOne(
    { key: 'main' },
    { $push: { slots: { id, label: `Slot ${id}`, start: hhmm(start), end: hhmm(new Date(start.getTime() + 60_000)), open: true } } },
  );
  return { id, day: dayKey(start) };
}

async function makeOrder(extra = {}) {
  const slot = await slotIn(extra.minutes ?? 180);
  seq += 1;
  return Order.create({
    code: `FF-B${seq}`,
    customer: new mongoose.Types.ObjectId(),
    customerName: 'Secret Customer',
    phone: '9123456789',
    address: '42 Private Lane',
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
    pickupDay: slot.day,
    pickupSlot: slot.id,
    shop: { id: who.shop._id, name: who.shop.name, lat: PIN.lat + 0.01, lng: PIN.lng },
    ...(extra.zone && { zone: extra.zone }),
  });
}

let phone = 9800000000;
async function makeDriver(fields = {}) {
  const number = (phone += 1);
  const driver = await Driver.create({
    name: `Driver ${number}`,
    phone: String(number),
    status: 'approved',
    online: true,
    location: { ...PIN, at: new Date() },
    ...fields,
  });
  const token = await login(Session, { driver: driver._id });
  await PushToken.create({ audience: 'driver', owner: driver._id, token: `drv-${number}-${'x'.repeat(30)}` });
  return { driver, token };
}

/** Runs the seller's own-driver window out, the way the scheduler does. */
async function closeWindow(order) {
  await call(`/seller/orders/${order.code}/assignment/estimate`, { token: who.shopToken, body: { minutes: 20 } });
  const past = new Date(Date.now() - 1000);
  await Order.updateOne({ _id: order._id }, { 'assignment.personalDeadlineAt': past });
  await AssignmentTask.updateOne({ orderCode: order.code, type: 'personal_deadline' }, { runAt: past });
  await assignment.tick();
  assert.equal((await Order.findById(order._id)).assignment.state, 'PERSONAL_ASSIGNMENT_EXPIRED');
}

const fresh = (order) => Order.findById(order._id);
const startBroadcast = (order, token = who.shopToken) => call(`/seller/orders/${order.code}/assignment/broadcast`, { token, body: {} });
const view = (order) => call(`/seller/orders/${order.code}/assignment`, { token: who.shopToken });
const requests = (token) => call('/driver/requests', { token });
const accept = (id, token) => call(`/driver/requests/${id}/accept`, { token, body: {} });
const rejectReq = (id, token) => call(`/driver/requests/${id}/reject`, { token, body: {} });
const active = (order) => ZoneBroadcast.findOne({ orderCode: order.code, status: 'active' });

describe('Zone broadcast', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('zone_broadcast_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    await getSettings();
    await Settings.updateOne({ key: 'main' }, { 'billing.driver.pickupPerKm': 10 });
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
    app.use(notFound);
    app.use(errorHandler);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api`;

    who.shop = await Shop.create({ phone: '9000000030', ownerName: 'Asha', name: 'Asha Laundry', status: 'approved' });
    who.other = await Shop.create({ phone: '9000000031', ownerName: 'Bina', name: 'Bina Laundry', status: 'approved' });
    who.shopToken = await login(ShopSession, { shop: who.shop._id });
    who.otherToken = await login(ShopSession, { shop: who.other._id });
  });

  after(async () => {
    server.close();
    await mongoose.disconnect();
    await db.stop();
  });

  beforeEach(async () => {
    // Every test starts with no drivers, so each builds exactly the crowd it needs.
    await Driver.deleteMany({});
    await PushToken.deleteMany({});
    await Settings.updateOne(
      { key: 'main' },
      {
        'assignment.maxBroadcastRetries': 3,
        'assignment.broadcastSeconds': 300,
        'assignment.autoBroadcast': false,
        'assignment.zoneMatching': true,
        'assignment.adjacentZones': false,
        'assignment.independentDriversEnabled': true,
      },
    );
    sent.length = 0;
  });

  it('cannot start before the seller’s own-driver time has ended', async () => {
    await makeDriver();
    const order = await makeOrder();
    assert.equal((await startBroadcast(order)).status, 409);
    await call(`/seller/orders/${order.code}/assignment/estimate`, { token: who.shopToken, body: { minutes: 30 } });
    const res = await startBroadcast(order);
    assert.equal(res.status, 409);
    assert.match(res.data.error, /own driver time/);
    assert.equal(await ZoneBroadcast.countDocuments({ orderCode: order.code }), 0);
    assert.equal((await view(order)).data.canBroadcast, false);
  });

  it('asks only drivers who are verified, online, live, near and free', async () => {
    const good = await makeDriver();
    await makeDriver({ online: false });
    await makeDriver({ status: 'pending' });
    await makeDriver({ status: 'blocked' });
    await makeDriver({ laundryEnabled: false });
    await makeDriver({ location: undefined });
    await makeDriver({ location: { lat: PIN.lat + 1, lng: PIN.lng, at: new Date() } }); // far away
    await makeDriver({ location: { ...PIN, at: new Date(Date.now() - 3600_000) } }); // stale

    const order = await makeOrder();
    // Someone who is online but already has a pickup in this very slot.
    const busy = await makeDriver();
    await Job.create({
      orderId: 'FF-OTHER', type: 'pickup', driver: busy.driver._id, status: 'assigned',
      day: order.pickupDay, slotLabel: `Slot ${order.pickupSlot}`, dueAt: new Date(Date.now() + 3600_000),
      customer: { name: 'x', phone: '9', address: 'a', area: 'b' }, otp: '1234',
    });

    await closeWindow(order);
    const preview = (await view(order)).data;
    assert.equal(preview.canBroadcast, true);
    assert.equal(preview.broadcast.preview.eligibleDrivers, 1);
    assert.ok(preview.broadcast.preview.estimatedEarning > 0);

    const res = await startBroadcast(order);
    assert.equal(res.status, 200);
    assert.equal(res.data.state, 'BROADCASTING');
    const b = await active(order);
    assert.deepEqual(b.targets.map(String), [good.driver.id]);
    assert.equal(b.attempt, 1);
  });

  it('reaches eligible online zone drivers even without a push token or after going online from currentLocation', async () => {
    const noPush = await makeDriver({
      online: false,
      location: undefined,
      currentLocation: { ...PIN, address: 'Vijay Nagar', area: 'Vijay Nagar', at: new Date() },
    });
    await PushToken.deleteMany({ owner: noPush.driver._id });

    const onlineRes = await call('/driver/me/online', { token: noPush.token, method: 'PATCH', body: { online: true } });
    assert.equal(onlineRes.status, 200);

    const order = await makeOrder();
    await closeWindow(order);
    const preview = (await view(order)).data;
    assert.equal(preview.broadcast.preview.eligibleDrivers, 1);

    const res = await startBroadcast(order);
    assert.equal(res.status, 200);
    const list = (await requests(noPush.token)).data.requests;
    assert.equal(list.length, 1);
    assert.equal(list[0].booking, order.code);
    assert.equal((await accept(list[0].id, noPush.token)).status, 200);
  });

  it('pushes the request to those drivers without any customer details', async () => {
    const a = await makeDriver();
    const b = await makeDriver();
    const order = await makeOrder();
    await closeWindow(order);
    await startBroadcast(order);

    const message = sent.find((m) => m.notification.title === 'New pickup request');
    assert.ok(message);
    assert.equal(message.tokens.length, 2);
    assert.ok(a && b);
    const text = JSON.stringify(message);
    for (const secret of ['Secret Customer', '9123456789', '42 Private Lane']) assert.ok(!text.includes(secret));
    const sentTo = await ZoneBroadcast.findOne({ orderCode: order.code });
    assert.equal(message.data.link, `/driver/requests/${sentTo.id}`);
    assert.equal(message.data.type, 'trip.request');
    assert.equal(message.data.broadcastId, sentTo.id);
  });

  it('is idempotent: repeated and simultaneous starts make one broadcast', async () => {
    await makeDriver();
    const order = await makeOrder();
    await closeWindow(order);
    const results = await Promise.all(Array.from({ length: 6 }, () => startBroadcast(order)));
    assert.ok(results.every((r) => r.status === 200), JSON.stringify(results.map((r) => r.status)));
    assert.equal(await ZoneBroadcast.countDocuments({ orderCode: order.code }), 1);
    assert.equal((await fresh(order)).assignment.broadcastCount, 1);
  });

  it('shows drivers a request with locality and slot, never the customer', async () => {
    const mine = await makeDriver();
    const order = await makeOrder();
    await closeWindow(order);
    await startBroadcast(order);

    const { data } = await requests(mine.token);
    assert.equal(data.requests.length, 1);
    const [r] = data.requests;
    assert.equal(r.booking, order.code);
    assert.equal(r.locality, 'Vijay Nagar');
    assert.ok(r.estimatedEarning > 0 && r.distanceKm !== undefined && r.expiresAt && data.serverNow);
    const text = JSON.stringify(data);
    for (const secret of ['Secret Customer', '9123456789', '42 Private Lane']) assert.ok(!text.includes(secret));

    const outsider = await makeDriver();
    assert.equal((await requests(outsider.token)).data.requests.length, 0); // joined after the broadcast
    assert.equal((await accept(r.id, outsider.token)).status, 404);
  });

  it('gives the booking to the first driver to accept, even when many accept at once', async () => {
    const crowd = await Promise.all(Array.from({ length: 6 }, () => makeDriver()));
    const order = await makeOrder();
    await closeWindow(order);
    await startBroadcast(order);
    const b = await active(order);

    const results = await Promise.all(crowd.map((d) => accept(b.id, d.token)));
    const winners = results.filter((r) => r.status === 200);
    const losers = results.filter((r) => r.status !== 200);
    assert.equal(winners.length, 1, JSON.stringify(results.map((r) => [r.status, r.data.error])));
    assert.equal(losers.length, 5);
    assert.ok(losers.every((r) => r.status === 409 && /already been assigned to another driver/.test(r.data.error)));

    const jobs = await Job.find({ orderId: order.code, current: true });
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].status, 'assigned');
    assert.equal(jobs[0].assignmentType, 'broadcast');
    const after = await fresh(order);
    assert.equal(after.assignment.state, 'DRIVER_ASSIGNED');
    assert.equal(after.assignment.driverType, 'independent');
    assert.equal(String(after.driver), String(jobs[0].driver));
    assert.equal(after.stage, 1);
    const closed = await ZoneBroadcast.findById(b._id);
    assert.equal(closed.status, 'accepted');
    assert.equal(String(closed.acceptedDriver), String(jobs[0].driver));
    assert.equal(String(closed.job), String(jobs[0]._id));

    // Later attempts fail, the seller cannot broadcast again, and the list is empty.
    assert.equal((await accept(b.id, crowd[0].token)).status, 409);
    assert.equal((await view(order)).data.canBroadcast, false);
    assert.equal((await startBroadcast(order)).status, 409);
    const winner = crowd.find((d) => d.driver.id === String(jobs[0].driver));
    const mine = await call('/driver/jobs/dashboard', { token: winner.token });
    assert.equal(mine.data.pickups.length, 1);
  });

  it('re-checks the driver at the moment of accepting', async () => {
    const a = await makeDriver();
    const b = await makeDriver();
    const order = await makeOrder();
    await closeWindow(order);
    await startBroadcast(order);
    const id = (await active(order)).id;

    await Driver.updateOne({ _id: a.driver._id }, { online: false });
    assert.equal((await accept(id, a.token)).status, 409);
    await Driver.updateOne({ _id: b.driver._id }, { status: 'blocked' });
    assert.equal((await accept(id, b.token)).status, 403); // blocked drivers cannot even sign in to jobs
    assert.equal((await active(order))?.status, 'active'); // the request is still open for others
  });

  it('keeps a driver who turned it down out of later attempts', async () => {
    const a = await makeDriver();
    const b = await makeDriver();
    const order = await makeOrder();
    await closeWindow(order);
    await startBroadcast(order);
    const first = await active(order);

    assert.equal((await rejectReq(first.id, a.token)).status, 204);
    assert.equal((await rejectReq(first.id, a.token)).status, 204); // answering twice is harmless
    assert.equal((await requests(a.token)).data.requests.length, 0);
    assert.equal((await view(order)).data.broadcast.current.declined, 1);

    await ZoneBroadcast.updateOne({ _id: first._id }, { expiresAt: new Date(Date.now() - 1000) });
    await assignment.tick();
    assert.equal((await fresh(order)).assignment.state, 'BROADCAST_FAILED');

    assert.equal((await startBroadcast(order)).status, 200);
    const second = await active(order);
    assert.equal(second.attempt, 2);
    assert.deepEqual(second.targets.map(String), [b.driver.id]);
  });

  it('ends early when every driver declines, and offers a retry', async () => {
    const crowd = await Promise.all([makeDriver(), makeDriver()]);
    const order = await makeOrder();
    await closeWindow(order);
    await startBroadcast(order);
    const b = await active(order);
    for (const d of crowd) await rejectReq(b.id, d.token);
    assert.equal((await fresh(order)).assignment.state, 'BROADCAST_FAILED');
    const v = (await view(order)).data;
    assert.equal(v.broadcast.last.status, 'expired');
    assert.equal(v.broadcast.last.closeReason, 'Every driver declined');
    // Both turned it down, so nobody is left to ask, and starting says so.
    assert.equal(v.canBroadcast, true);
    assert.equal(v.broadcast.preview.eligibleDrivers, 0);
    assert.match((await startBroadcast(order)).data.error, /No eligible driver/);
  });

  it('expires on its own, retries, stops at the retry limit, then flags an admin', async () => {
    await Settings.updateOne({ key: 'main' }, { 'assignment.maxBroadcastRetries': 1, 'assignment.escalationMinutes': 30 });
    await makeDriver();
    const order = await makeOrder();
    await closeWindow(order);

    for (const attempt of [1, 2]) {
      assert.equal((await startBroadcast(order)).status, 200);
      const b = await active(order);
      assert.equal(b.attempt, attempt);
      const past = new Date(Date.now() - 1000);
      await ZoneBroadcast.updateOne({ _id: b._id }, { expiresAt: past });
      await AssignmentTask.updateOne({ orderCode: order.code, type: 'broadcast_expiry' }, { runAt: past });
      await Promise.all([assignment.runDueTasks(), assignment.runDueTasks()]);
      const state = await fresh(order);
      assert.equal(state.assignment.state, 'BROADCAST_FAILED');
      assert.equal((await ZoneBroadcast.findById(b._id)).status, 'expired');
    }

    const third = await startBroadcast(order);
    assert.equal(third.status, 409);
    assert.match(third.data.error, /No more broadcast attempts/);
    assert.equal((await view(order)).data.broadcast.attemptsLeft, 0);

    // Nobody has been flagged yet; once the escalation time passes, an admin is told.
    assert.equal((await fresh(order)).assignment.escalated, false);
    await AssignmentTask.updateOne({ orderCode: order.code, type: 'escalate' }, { runAt: new Date(Date.now() - 1000) });
    await assignment.runDueTasks();
    assert.equal((await fresh(order)).assignment.escalated, true);

    const admin = { 'x-gateway-key': process.env.ADMIN_GATEWAY_KEY, 'x-gateway-role': 'admin', 'x-admin-email': 't@example.com' };
    const list = await call('/admin/assignments/escalations', { headers: admin });
    assert.deepEqual(list.data.bookings.map((x) => x.code), [order.code]);
    const history = await call('/admin/assignments/broadcasts', { headers: admin });
    assert.equal(history.data.broadcasts.filter((x) => x.booking === order.code).length, 2);
    const trail = await call(`/admin/assignments/history/${order.code}`, { headers: admin });
    const actions = trail.data.events.map((e) => e.action);
    assert.ok(['window_expired', 'broadcast_started', 'broadcast_expired', 'escalated'].every((a) => actions.includes(a)));
  });

  it('does not use up an attempt when nobody is available', async () => {
    const order = await makeOrder();
    await closeWindow(order);
    const res = await startBroadcast(order);
    assert.equal(res.status, 409);
    assert.match(res.data.error, /No eligible driver/);
    assert.equal((await fresh(order)).assignment.broadcastCount, 0);
    assert.equal((await fresh(order)).assignment.state, 'PERSONAL_ASSIGNMENT_EXPIRED');
    await makeDriver();
    assert.equal((await startBroadcast(order)).status, 200);
  });

  it('matches drivers to the zone unless adjacent zones are allowed', async () => {
    const zoneA = await Zone.create({ name: 'Zone A' });
    const zoneB = await Zone.create({ name: 'Zone B' });
    const inA = await makeDriver({ serviceZones: [zoneA._id] });
    const anywhere = await makeDriver({ serviceZones: [] });
    const inB = await makeDriver({ serviceZones: [zoneB._id] });
    const order = await makeOrder({ zone: { id: zoneA._id, name: 'Zone A' } });
    const settings = await getSettings();

    const names = async () => (await broadcast.eligibleDrivers(await fresh(order), await getSettings())).map((d) => d.id).sort();
    assert.deepEqual(await names(), [inA.driver.id, anywhere.driver.id].sort());
    await Settings.updateOne({ key: 'main' }, { 'assignment.adjacentZones': true });
    assert.deepEqual(await names(), [inA.driver.id, anywhere.driver.id, inB.driver.id].sort());
    assert.ok(settings);
  });

  it('never offers an independent broadcast to a driver who is any seller’s own, even for another shop', async () => {
    const independent = await makeDriver();
    const ownHere = await makeDriver();
    const ownElsewhere = await makeDriver();
    await SellerDriverLink.create({ shop: who.shop._id, driver: ownHere.driver._id, phone: ownHere.driver.phone, name: 'Mine', status: 'active' });
    const otherShop = await Shop.create({ phone: '9000099999', ownerName: 'Other', name: 'Other Shop', status: 'approved', location: PIN });
    await SellerDriverLink.create({ shop: otherShop._id, driver: ownElsewhere.driver._id, phone: ownElsewhere.driver.phone, name: 'Theirs', status: 'active' });

    const order = await makeOrder();
    const names = (await broadcast.eligibleDrivers(await fresh(order), await getSettings())).map((d) => d.id);
    assert.ok(names.includes(independent.driver.id));
    assert.ok(!names.includes(ownHere.driver.id));
    assert.ok(!names.includes(ownElsewhere.driver.id));

    // Leaves who.shop as later tests expect it: with no seller driver link yet.
    await SellerDriverLink.deleteMany({ shop: { $in: [who.shop._id, otherShop._id] } });
  });

  it('cancels the broadcast and tells drivers it is gone when the booking is cancelled', async () => {
    const d = await makeDriver();
    const order = await makeOrder();
    await closeWindow(order);
    await startBroadcast(order);
    const id = (await active(order)).id;
    assert.equal((await call(`/seller/orders/${order.code}/reject`, { token: who.shopToken, body: { reason: 'Closed today' } })).status, 204);
    assert.equal((await ZoneBroadcast.findById(id)).status, 'cancelled');
    assert.equal((await accept(id, d.token)).status, 409);
    assert.equal((await requests(d.token)).data.requests.length, 0);
  });

  it('lets the seller stop a broadcast and use their own driver instead', async () => {
    await makeDriver();
    const own = await makeDriver();
    await SellerDriverLink.create({ shop: who.shop._id, driver: own.driver._id, phone: own.driver.phone, name: 'Own', status: 'active' });
    const order = await makeOrder();
    await closeWindow(order);
    await startBroadcast(order);
    // Mid-broadcast the seller cannot pick a personal driver…
    const link = await SellerDriverLink.findOne({ shop: who.shop._id });
    const blocked = await call(`/seller/orders/${order.code}/assignment/personal`, { token: who.shopToken, body: { linkId: String(link._id) } });
    assert.equal(blocked.status, 409);
    // …until they stop it.
    const stopped = await call(`/seller/orders/${order.code}/assignment/broadcast/cancel`, { token: who.shopToken, body: {} });
    assert.equal(stopped.data.state, 'PERSONAL_ASSIGNMENT_EXPIRED');
    const assigned = await call(`/seller/orders/${order.code}/assignment/personal`, { token: who.shopToken, body: { linkId: String(link._id) } });
    assert.equal(assigned.data.state, 'PERSONAL_ASSIGNED');
  });

  it('keeps one seller from broadcasting another seller’s booking', async () => {
    await makeDriver();
    const order = await makeOrder();
    await closeWindow(order);
    assert.equal((await startBroadcast(order, who.otherToken)).status, 404);
  });

  it('repairs a win that never became a trip, as after a crash', async () => {
    await makeDriver();
    const order = await makeOrder();
    await closeWindow(order);
    await startBroadcast(order);
    const b = await active(order);
    await ZoneBroadcast.updateOne({ _id: b._id }, { status: 'accepted', acceptedDriver: b.targets[0], closedAt: new Date(Date.now() - 5 * 60_000) });
    await assignment.tick();
    assert.equal((await fresh(order)).assignment.state, 'BROADCAST_FAILED');
    assert.equal((await startBroadcast(order)).status, 200);
  });

  it('puts the booking back with the seller when the winner gives it up', async () => {
    const d = await makeDriver();
    const order = await makeOrder();
    await closeWindow(order);
    await startBroadcast(order);
    await accept((await active(order)).id, d.token);
    const job = await Job.findOne({ orderId: order.code, current: true });
    const res = await call(`/driver/jobs/${job.id}/missed`, { token: d.token, body: { reason: 'Customer unavailable' } });
    assert.equal(res.status, 200);
    const after = await fresh(order);
    assert.equal(after.assignment.state, 'PERSONAL_ASSIGNMENT_EXPIRED');
    assert.equal(after.driver, null);
    assert.equal((await view(order)).data.canBroadcast, true);
  });

  it('broadcasts by itself, but only after the window, when an admin switches that on', async () => {
    await Settings.updateOne({ key: 'main' }, { 'assignment.autoBroadcast': true });
    await makeDriver();
    const order = await makeOrder();
    await call(`/seller/orders/${order.code}/assignment/estimate`, { token: who.shopToken, body: { minutes: 20 } });
    await assignment.tick();
    assert.equal(await ZoneBroadcast.countDocuments({ orderCode: order.code }), 0); // the window is still open

    const past = new Date(Date.now() - 1000);
    await Order.updateOne({ _id: order._id }, { 'assignment.personalDeadlineAt': past });
    await AssignmentTask.updateOne({ orderCode: order.code, type: 'personal_deadline' }, { runAt: past });
    await assignment.tick();
    assert.equal((await fresh(order)).assignment.state, 'BROADCASTING');
    assert.equal((await active(order)).startedBy, 'system');
  });

  it('is switched off by the admin setting', async () => {
    await makeDriver();
    const order = await makeOrder();
    await closeWindow(order);
    await Settings.updateOne({ key: 'main' }, { 'assignment.independentDriversEnabled': false });
    assert.equal((await startBroadcast(order)).status, 403);
  });

  describe('automatic personal-first broadcast', () => {
    beforeEach(async () => {
      await Settings.updateOne({ key: 'main' }, { 'assignment.autoPersonalBroadcast': true });
    });

    after(async () => {
      await Settings.updateOne({ key: 'main' }, { 'assignment.autoPersonalBroadcast': false });
    });

    it('asks only the seller’s own eligible drivers first, automatically, and assigns the one who accepts', async () => {
      const mine = await makeDriver();
      await SellerDriverLink.create({ shop: who.shop._id, driver: mine.driver._id, phone: mine.driver.phone, name: 'Mine', status: 'active' });
      const order = await makeOrder();

      await assignment.tick();
      assert.equal((await fresh(order)).assignment.state, 'PERSONAL_WINDOW');
      const personal = await ZoneBroadcast.findOne({ orderCode: order.code, status: 'active' });
      assert.equal(personal.scope, 'seller');
      assert.deepEqual(personal.targets.map(String), [mine.driver.id]);

      const res = await accept(personal.id, mine.token);
      assert.equal(res.status, 200);
      const settled = await fresh(order);
      assert.equal(settled.assignment.state, 'DRIVER_ASSIGNED');
      assert.equal(settled.assignment.driverType, 'personal');

      await SellerDriverLink.deleteMany({ shop: who.shop._id });
    });

    it('falls through to an independent broadcast once the seller’s own drivers let the window pass', async () => {
      const mine = await makeDriver();
      await SellerDriverLink.create({ shop: who.shop._id, driver: mine.driver._id, phone: mine.driver.phone, name: 'Mine', status: 'active' });
      const other = await makeDriver();
      const order = await makeOrder();

      await assignment.tick();
      assert.equal((await fresh(order)).assignment.state, 'PERSONAL_WINDOW');

      const past = new Date(Date.now() - 1000);
      await Order.updateOne({ _id: order._id }, { 'assignment.personalDeadlineAt': past });
      await AssignmentTask.updateOne({ orderCode: order.code, type: 'personal_deadline' }, { runAt: past });
      await assignment.tick();

      const settled = await fresh(order);
      assert.equal(settled.assignment.state, 'BROADCASTING');
      const independent = await active(order);
      assert.equal(independent.scope, 'independent');
      assert.deepEqual(independent.targets.map(String), [other.driver.id]);

      await SellerDriverLink.deleteMany({ shop: who.shop._id });
    });

    it('starts an independent broadcast right away when the seller has no eligible driver of their own', async () => {
      await makeDriver();
      const order = await makeOrder();

      await assignment.tick();
      const settled = await fresh(order);
      assert.equal(settled.assignment.state, 'BROADCASTING');
      assert.equal((await active(order)).scope, 'independent');
    });
  });
});
