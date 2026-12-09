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
const { unpaidByDriver, payDriver } = require('../services/driverEarnings');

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
