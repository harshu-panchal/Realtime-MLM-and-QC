import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
const { MongoMemoryServer } = __mongodb_memory_server;
import { SellerDriverLink } from '../models/SellerDriverLink.js';
import { ZoneBroadcast as Broadcast } from '../models/ZoneBroadcast.js';
__Finance; // the admin Broadcast model must not collide
import { getSettings } from '../models/Settings.js';
import { Driver } from '../models/Driver.js';
import __mongodb_memory_server from 'mongodb-memory-server';
import * as __Finance from '../models/Finance.js';

let mongod;
test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([SellerDriverLink.init(), Broadcast.init()]);
});
test.after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

const id = () => new mongoose.Types.ObjectId();

test('settings carry assignment defaults', async () => {
  const { assignment } = await getSettings();
  assert.equal(assignment.broadcastSeconds, 300);
  assert.equal(assignment.autoBroadcast, false);
  assert.equal(assignment.personalDriversEnabled, true);
});

test('a seller cannot hold two live links to one phone, but can re-invite after removal', async () => {
  const shop = id();
  const base = { shop, phone: '9000000001', name: 'Ravi' };
  const first = await SellerDriverLink.create(base);
  await assert.rejects(SellerDriverLink.create(base), { code: 11000 });
  await SellerDriverLink.updateOne({ _id: first._id }, { status: 'removed' });
  await SellerDriverLink.create(base);
  await SellerDriverLink.create({ ...base, shop: id() }); // another seller is unaffected
});

test('only one active broadcast per order', async () => {
  const base = { orderCode: 'FF-1', shop: id(), expiresAt: new Date(Date.now() + 1000) };
  const first = await Broadcast.create(base);
  await assert.rejects(Broadcast.create(base), { code: 11000 });
  await Broadcast.updateOne({ _id: first._id }, { status: 'expired' });
  await Broadcast.create({ ...base, attempt: 2 });
});

test('drivers default to laundry enabled with no zones', async () => {
  const driver = await Driver.create({ name: 'A', phone: '9111111111' });
  assert.equal(driver.laundryEnabled, true);
  assert.equal(driver.serviceZones.length, 0);
});
