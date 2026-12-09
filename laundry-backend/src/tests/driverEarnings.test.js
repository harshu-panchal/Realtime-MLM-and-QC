// A seller's own driver is paid by the seller directly, outside the app: the
// platform must never count that trip as money it owes, or pay it out itself.
// Runs on a temporary in-memory database.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const { Driver } = require('../models/Driver');
const { Job } = require('../models/Job');
const { DriverPayout } = require('../models/DriverPayout');
const { DriverPayoutRequest } = require('../models/DriverPayoutRequest');
const {
  unpaidByDriver,
  payDriver,
  requestPayout,
  approvePayoutRequest,
  rejectPayoutRequest,
} = require('../services/driverEarnings');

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
});
