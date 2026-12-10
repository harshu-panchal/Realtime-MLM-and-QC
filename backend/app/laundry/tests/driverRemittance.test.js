// A broadcast driver who collects COD cash keeps their own trip pay out of it
// and owes the admin only what is left (services/driverEarnings
// settleCashCollection), then reports paying it outside the app
// (services/driverRemittance). Runs on a temporary in-memory database.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;

import express from 'express';
import { errorHandler } from '../middleware/errors.js';
import financeRoutes from '../routes/admin/finance.js';
import { Driver } from '../models/Driver.js';
import { Job } from '../models/Job.js';
import { DriverPayout } from '../models/DriverPayout.js';
import { DriverRemittance } from '../models/DriverRemittance.js';
import { settleCashCollection, unpaidByDriver } from '../services/driverEarnings.js';
import { driverStats } from '../services/driverStats.js';
import { owedByDriver, requestRemittance, confirmRemittance, rejectRemittance } from '../services/driverRemittance.js';
import __mongodb_memory_server from 'mongodb-memory-server';

let db;
let driver;

const job = (overrides) =>
  Job.create({
    orderId: 'ORD-1',
    type: 'delivery',
    driver: driver._id,
    assignmentType: 'broadcast',
    status: 'done',
    day: '2026-01-01',
    dueAt: new Date(),
    customer: { name: 'x', phone: '9', address: 'a', area: 'b' },
    otp: '1234',
    payoutId: null,
    ...overrides,
  });

describe('COD cash a broadcast driver keeps and remits', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('driver_remittance_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });

  after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });

  let phone = 9300000000;
  beforeEach(async () => {
    await Job.deleteMany({});
    await DriverPayout.deleteMany({});
    await DriverRemittance.deleteMany({});
    driver = await Driver.create({ name: 'D', phone: String((phone += 1)), status: 'approved' });
  });

  it('nets the driver’s own trip pay out of what they owe the admin', async () => {
    const delivery = await job({ earning: 60, pay: { gross: 60, net: 60 } });

    const { kept, netOwed } = await settleCashCollection(delivery, 540);
    assert.equal(kept, 60);
    assert.equal(netOwed, 480);

    const saved = await Job.findById(delivery._id);
    assert.equal(saved.cashSettled, true);
    assert.equal(saved.payment.netOwed, 480);

    const statsFor = await driverStats();
    assert.equal(statsFor(driver._id).cashHeld, 480);
  });

  it('also settles a sibling leg the same driver did on the same order, out of the same cash', async () => {
    const pickup = await job({ orderId: 'ORD-2', type: 'pickup', earning: 30, pay: { gross: 30, net: 30 } });
    const delivery = await job({ orderId: 'ORD-2', type: 'delivery', earning: 60, pay: { gross: 60, net: 60 } });

    const { kept, netOwed } = await settleCashCollection(delivery, 540);
    assert.equal(kept, 90);
    assert.equal(netOwed, 450);

    const savedPickup = await Job.findById(pickup._id);
    assert.equal(savedPickup.cashSettled, true);
    assert.equal(savedPickup.payment.netOwed, 0, 'only the job that collected the cash carries the owed amount');

    const owed = await unpaidByDriver();
    assert.equal(owed.get(String(driver._id))?.amount ?? 0, 0, 'both legs are excluded from what the platform owes the driver');
  });

  it('leaves a different driver’s leg on the same order untouched, still owed by the platform', async () => {
    const other = await Driver.create({ name: 'Other', phone: String((phone += 1)), status: 'approved' });
    const pickup = await Job.create({
      orderId: 'ORD-3',
      type: 'pickup',
      driver: other._id,
      assignmentType: 'broadcast',
      status: 'done',
      day: '2026-01-01',
      dueAt: new Date(),
      customer: { name: 'x', phone: '9', address: 'a', area: 'b' },
      otp: '1234',
      payoutId: null,
      earning: 30,
      pay: { gross: 30, net: 30 },
    });
    const delivery = await job({ orderId: 'ORD-3', earning: 60, pay: { gross: 60, net: 60 } });

    const { kept, netOwed } = await settleCashCollection(delivery, 540);
    assert.equal(kept, 60, 'only the collecting driver’s own earning is netted off');
    assert.equal(netOwed, 480);

    const savedPickup = await Job.findById(pickup._id);
    assert.equal(savedPickup.cashSettled, false);

    const owed = await unpaidByDriver();
    assert.equal(owed.get(String(other._id))?.amount, 30, 'the other driver is still owed their own leg');
  });

  it('does not re-net a sibling leg the admin already paid out separately', async () => {
    const pickup = await job({
      orderId: 'ORD-4',
      type: 'pickup',
      earning: 30,
      pay: { gross: 30, net: 30 },
      payoutId: new mongoose.Types.ObjectId(),
    });
    const delivery = await job({ orderId: 'ORD-4', earning: 60, pay: { gross: 60, net: 60 } });

    const { kept, netOwed } = await settleCashCollection(delivery, 540);
    assert.equal(kept, 60);
    assert.equal(netOwed, 480);

    const savedPickup = await Job.findById(pickup._id);
    assert.equal(savedPickup.cashSettled, false, 'an already-paid leg is left alone');
  });
});

describe('Driver-reported remittance, confirmed or rejected by admin', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('driver_remittance_request_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });

  after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });

  let phone = 9400000000;
  beforeEach(async () => {
    await Job.deleteMany({});
    await DriverRemittance.deleteMany({});
    driver = await Driver.create({ name: 'D', phone: String((phone += 1)), status: 'approved' });
  });

  it('refuses a request when nothing is owed', async () => {
    await assert.rejects(requestRemittance(driver, { reference: 'utr-1' }), /no cash owed/);
  });

  it('refuses a second request while one is pending', async () => {
    const delivery = await job({ earning: 60, pay: { gross: 60, net: 60 } });
    await settleCashCollection(delivery, 540);

    await requestRemittance(driver, { reference: 'utr-1' });
    await assert.rejects(requestRemittance(driver, { reference: 'utr-2' }), /already pending/);
  });

  it('confirming marks the owed cash deposited and clears what is owed', async () => {
    const delivery = await job({ earning: 60, pay: { gross: 60, net: 60 } });
    await settleCashCollection(delivery, 540);

    const request = await requestRemittance(driver, { reference: 'utr-1' });
    assert.equal(request.amount, 480);

    const confirmed = await confirmRemittance(request, { decidedBy: 'admin@test' });
    assert.equal(confirmed.status, 'confirmed');

    const saved = await Job.findById(delivery._id);
    assert.ok(saved.payment.depositedAt);

    const owed = await owedByDriver(driver);
    assert.equal(owed.amount, 0);
  });

  it('rejecting leaves the cash owed so the driver can report again', async () => {
    const delivery = await job({ earning: 60, pay: { gross: 60, net: 60 } });
    await settleCashCollection(delivery, 540);

    const request = await requestRemittance(driver, { reference: 'utr-1' });
    await rejectRemittance(request, { decidedBy: 'admin@test' });

    const updated = await DriverRemittance.findById(request._id);
    assert.equal(updated.status, 'rejected');

    const owed = await owedByDriver(driver);
    assert.equal(owed.amount, 480);

    const again = await requestRemittance(driver, { reference: 'utr-2' });
    assert.equal(again.amount, 480);
  });

  it('confirms the current owed total when more COD cash piles up after requesting, and blocks a stale UI amount until refreshed', async () => {
    const delivery = await job({ earning: 60, pay: { gross: 60, net: 60 } });
    await settleCashCollection(delivery, 540);
    const request = await requestRemittance(driver, { reference: 'utr-1' });
    assert.equal(request.amount, 480);

    // Another COD delivery finishes before the admin reviews the report.
    const delivery2 = await job({ orderId: 'ORD-5', earning: 40, pay: { gross: 40, net: 40 } });
    await settleCashCollection(delivery2, 300);

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.admin = { email: 'admin@test' };
      next();
    });
    app.use('/admin/finance', financeRoutes);
    app.use(errorHandler);
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const base = `http://127.0.0.1:${server.address().port}/admin/finance`;

    try {
      const stale = await fetch(`${base}/driver-remittances/${request._id}/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expected: 480 }),
      });
      assert.equal(stale.status, 409);

      const listRes = await fetch(`${base}/driver-remittances`);
      const list = await listRes.json();
      assert.equal(list.length, 1);
      assert.equal(list[0].amount, 740);
      assert.equal(list[0].jobs, 2);

      const ok = await fetch(`${base}/driver-remittances/${request._id}/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expected: list[0].amount }),
      });
      assert.equal(ok.status, 200);
      const body = await ok.json();
      assert.equal(body.amount, 740);
      assert.equal(body.jobs, 2);

      const owed = await owedByDriver(driver);
      assert.equal(owed.amount, 0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
