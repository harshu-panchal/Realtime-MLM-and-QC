// A seller's own driver is paid by the seller directly, outside the app: the
// platform must never count that trip as money it owes, or pay it out itself.
// Runs on a temporary in-memory database.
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
import { DriverPayoutRequest } from '../models/DriverPayoutRequest.js';
import { unpaidByDriver, payDriver, requestPayout, approvePayoutRequest, rejectPayoutRequest } from '../services/driverEarnings.js';
import __mongodb_memory_server from 'mongodb-memory-server';

let db;
let driver;

const job = (overrides) =>
  Job.create({
    orderId: `ORD-${Math.random().toString(36).slice(2)}`,
    type: 'pickup',
    driver: driver._id,
    status: 'done',
    day: '2026-01-01',
    dueAt: new Date(),
    customer: { name: 'x', phone: '9', address: 'a', area: 'b' },
    otp: '1234',
    payoutId: null,
    ...overrides,
  });

describe('Driver earnings exclude seller-paid (personal) trips', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('driver_earnings_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });

  after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });

  let phone = 9100000000;
  beforeEach(async () => {
    await Job.deleteMany({});
    await DriverPayout.deleteMany({});
    await DriverPayoutRequest.deleteMany({});
    driver = await Driver.create({ name: 'D', phone: String((phone += 1)), status: 'approved' });
  });

  it('leaves a personal trip out of what the platform still owes the driver', async () => {
    await job({ assignmentType: 'personal', earning: 100, pay: { gross: 100, net: 100 } });
    await job({ assignmentType: 'broadcast', earning: 60, pay: { gross: 60, net: 60 } });

    const owed = await unpaidByDriver();
    const row = owed.get(String(driver._id));
    assert.equal(row.net, 60);
    assert.equal(row.amount, 60);
  });

  it('never sweeps a personal trip into a platform payout', async () => {
    await job({ assignmentType: 'personal', earning: 100, pay: { gross: 100, net: 100 } });
    await job({ assignmentType: 'broadcast', earning: 60, pay: { gross: 60, net: 60 } });

    const payout = await payDriver(driver, { expected: 60, reference: 'ref-1', paidBy: 'admin' });
    assert.equal(payout.amount, 60);

    const personal = await Job.findOne({ assignmentType: 'personal' });
    assert.equal(personal.payoutId, null);
    const paid = await Job.findOne({ assignmentType: 'broadcast' });
    assert.equal(String(paid.payoutId), String(payout._id));
  });
});

describe('Driver-requested bulk payout, approved or rejected by admin', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('driver_payout_request_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });

  after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });

  let phone = 9200000000;
  beforeEach(async () => {
    await Job.deleteMany({});
    await DriverPayout.deleteMany({});
    await DriverPayoutRequest.deleteMany({});
    driver = await Driver.create({ name: 'D', phone: String((phone += 1)), status: 'approved' });
  });

  it('refuses a request when nothing is owed', async () => {
    await job({ assignmentType: 'personal', earning: 100, pay: { gross: 100, net: 100 } });
    await assert.rejects(requestPayout(driver), /Nothing is owed/);
  });

  it('refuses a second request while one is pending', async () => {
    await job({ assignmentType: 'broadcast', earning: 60, pay: { gross: 60, net: 60 } });
    await requestPayout(driver);
    await assert.rejects(requestPayout(driver), /already pending/);
  });

  it('approving pays the driver and settles the jobs, same as a direct payout', async () => {
    await job({ assignmentType: 'broadcast', earning: 60, pay: { gross: 60, net: 60 } });
    const request = await requestPayout(driver);
    assert.equal(request.amount, 60);

    const payout = await approvePayoutRequest(request, { paidBy: 'admin@test' });
    assert.equal(payout.amount, 60);

    const updated = await DriverPayoutRequest.findById(request._id);
    assert.equal(updated.status, 'approved');
    assert.equal(String(updated.payout), String(payout._id));

    const paidJob = await Job.findOne({ assignmentType: 'broadcast' });
    assert.equal(String(paidJob.payoutId), String(payout._id));

    const owed = await unpaidByDriver();
    assert.equal(owed.get(String(driver._id))?.amount ?? 0, 0);
  });

  it('rejecting leaves the jobs unpaid so the driver can request again', async () => {
    await job({ assignmentType: 'broadcast', earning: 60, pay: { gross: 60, net: 60 } });
    const request = await requestPayout(driver);

    await rejectPayoutRequest(request, { decidedBy: 'admin@test' });
    const updated = await DriverPayoutRequest.findById(request._id);
    assert.equal(updated.status, 'rejected');

    const owed = await unpaidByDriver();
    assert.equal(owed.get(String(driver._id))?.amount, 60);

    const again = await requestPayout(driver);
    assert.equal(again.amount, 60);
  });

  it('approves and settles the current owed total when more trips are completed after requesting', async () => {
    await job({ assignmentType: 'broadcast', earning: 60, pay: { gross: 60, net: 60 } });
    const request = await requestPayout(driver);
    assert.equal(request.amount, 60);

    // Another job finishes before the admin reviews the request (now ₹100 owed total).
    await job({ assignmentType: 'broadcast', earning: 40, pay: { gross: 40, net: 40 } });

    const payout = await approvePayoutRequest(request, { paidBy: 'admin@test' });
    assert.equal(payout.amount, 100);
    assert.equal(payout.jobs, 2);

    const updated = await DriverPayoutRequest.findById(request._id);
    assert.equal(updated.status, 'approved');
    assert.equal(String(updated.payout), String(payout._id));

    const paidJobs = await Job.find({ driver: driver._id, assignmentType: 'broadcast' });
    assert.equal(paidJobs.every((j) => String(j.payoutId) === String(payout._id)), true);

    const owed = await unpaidByDriver();
    assert.equal(owed.get(String(driver._id))?.amount ?? 0, 0);

    // Approving an already-decided request again is rejected cleanly.
    await assert.rejects(approvePayoutRequest(request, { paidBy: 'admin@test' }), /already been decided/);
  });

  it('direct payout still blocks when expected does not match, while stale UI approve recovers via live refresh', async () => {
    await job({ assignmentType: 'broadcast', earning: 60, pay: { gross: 60, net: 60 } });
    const request = await requestPayout(driver);
    await job({ assignmentType: 'broadcast', earning: 40, pay: { gross: 40, net: 40 } });

    // Manual direct payout with a stale amount must still fail safely.
    await assert.rejects(payDriver(driver, { expected: 60, reference: 'utr-1', paidBy: 'admin@test' }), /amount has changed/);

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
      // Stale UI expected amount fails once without getting the request stuck...
      const stale = await fetch(`${base}/driver-payout-requests/${request._id}/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expected: 60 }),
      });
      assert.equal(stale.status, 409);

      // ...the list returns the live ₹100 owed alongside requested ₹60...
      const listRes = await fetch(`${base}/driver-payout-requests`);
      const list = await listRes.json();
      assert.equal(list.length, 1);
      assert.equal(list[0].requestedAmount, 60);
      assert.equal(list[0].requestedJobs, 1);
      assert.equal(list[0].amount, 100);
      assert.equal(list[0].jobs, 2);

      // ...and approving with the refreshed amount settles everything.
      const ok = await fetch(`${base}/driver-payout-requests/${request._id}/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expected: list[0].amount }),
      });
      assert.equal(ok.status, 200);
      const body = await ok.json();
      assert.equal(body.payout.amount, 100);
      assert.equal(body.payout.jobs, 2);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
