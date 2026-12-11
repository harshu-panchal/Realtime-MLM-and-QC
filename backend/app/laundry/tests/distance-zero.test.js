// A trip that measures to exactly 0 km (pickup at the shop's own address) is a
// real measurement, not a failed one: services/orders.js must not treat `km: 0`
// as "could not be measured" just because 0 is falsy. Runs on a temporary
// in-memory database, never the real one.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;
import __mongodb_memory_server from 'mongodb-memory-server';

import { Shop } from '../models/Shop.js';
import { Driver } from '../models/Driver.js';
import { Order } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { PushToken } from '../models/PushToken.js';
import { Settings, getSettings } from '../models/Settings.js';
import * as orders from '../services/orders.js';

const SAME_POINT = { lat: 22.7176, lng: 75.8719 };

describe('A 0 km trip is assignable and paid, not rejected as "unmeasured"', () => {
  let db;
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('laundry_distance_zero_test'));
  });
  after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });
  beforeEach(() => mongoose.connection.db.dropDatabase());

  async function makeOrder(shop) {
    const customer = new mongoose.Types.ObjectId();
    return Order.create({
      code: 'FF-Z1',
      customer,
      customerName: 'Tara',
      phone: '9123456789',
      address: 'Same address as the shop',
      area: 'South Tukoganj',
      location: SAME_POINT, // identical to the shop: a genuine 0 km trip
      service: 'Wash',
      pieces: 3,
      subtotal: 300,
      total: 300,
      payment: { method: 'cod' },
      pickupOtp: '1111',
      deliveryOtp: '2222',
      placedAt: new Date(),
      pickupDay: '2026-01-01',
      shop: { id: shop._id, name: shop.name, lat: SAME_POINT.lat, lng: SAME_POINT.lng },
    });
  }

  async function makeDriver() {
    const driver = await Driver.create({
      name: 'Asha',
      phone: '9700000001',
      status: 'approved',
      online: true,
      location: { ...SAME_POINT, at: new Date() },
    });
    await PushToken.create({ audience: 'driver', owner: driver._id, token: `drv-${'x'.repeat(30)}` });
    return driver;
  }

  it('assigns a platform driver and pays the configured base fee, not ₹0', async () => {
    await getSettings();
    await Settings.updateOne(
      { key: 'main' },
      { 'billing.driverPayout.pickup': { baseFee: 25, includedKm: 2, perKmAfter: 10 } },
    );
    const shop = await Shop.create({ name: 'Shop', ownerName: 'Owner', phone: '9000000000', address: 'Addr', location: SAME_POINT });
    const order = await makeOrder(shop);
    const driver = await makeDriver();

    // distanceKm left undefined: measured automatically, via the straight-line
    // estimate in tests (no GOOGLE_MAPS_API_KEY). Identical points measure to 0.
    await orders.assignDriver(await Order.findById(order._id), driver);

    const job = await Job.findOne({ orderId: order.code, current: true, status: 'offered' });
    assert.ok(job, 'the trip was offered, not rejected with "could not be measured"');
    assert.equal(job.distanceKm, 0);
    assert.equal(job.pay.baseFee, 25);
    assert.equal(job.pay.gross, 25, 'the base fee is paid even though the distance is 0 km');
  });

  it("pays a seller's own driver their base fee for a 0 km trip, not ₹0", async () => {
    await getSettings();
    const shop = await Shop.create({
      name: 'Shop',
      ownerName: 'Owner',
      phone: '9000000000',
      address: 'Addr',
      location: SAME_POINT,
      driverPricing: { pickup: { baseFee: 15, includedKm: 1, perKmAfter: 8 } },
    });
    const order = await makeOrder(shop);
    const driver = await makeDriver();

    await orders.assignDriver(await Order.findById(order._id), driver, { personal: true, shopId: shop._id });

    const job = await Job.findOne({ orderId: order.code, current: true });
    assert.ok(job, 'a personal assignment at 0 km is never rejected');
    assert.equal(job.distanceKm, 0);
    assert.equal(job.pay.payer, 'seller');
    assert.equal(job.earning, 15, "the seller's own driver is paid their base fee, not net: 0");
  });
});
