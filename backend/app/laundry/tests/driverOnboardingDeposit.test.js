// A driver's one-time onboarding fee, paid by bank transfer and verified by
// admin ("Add Money"), replacing the old online payment gateway.
// Runs on a temporary in-memory database.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;

process.env.LAUNDRY_UPLOAD_DIR = path.join(os.tmpdir(), `laundry-driver-onboarding-${process.pid}`);

import { errorHandler } from '../middleware/errors.js';
import driverRoutes from '../routes/driver/index.js';
import { Driver } from '../models/Driver.js';
import { Session } from '../models/Session.js';
import { sha256 } from '../utils/otp.js';
import { approveDeposit, rejectDeposit } from '../services/driverOnboardingDeposit.js';
import Setting from '../../models/setting.js';
import __mongodb_memory_server from 'mongodb-memory-server';

let db;
let seq = 0;

const RECEIPT_FILE = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

async function makeDriver(onboardingPayment) {
  const driver = await Driver.create({
    phone: `9${(seq += 1)}0000000`.slice(0, 10),
    name: 'D',
    status: 'approved',
    onboardingPayment,
  });
  const token = crypto.randomBytes(16).toString('hex');
  await Session.create({ tokenHash: sha256(token), driver: driver._id, expiresAt: new Date(Date.now() + 3600_000) });
  return { driver, token };
}

describe('Driver onboarding fee: Add Money by bank transfer, verified by admin', () => {
  let app;
  let server;
  let base;

  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('driver_onboarding_deposit_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

    app = express();
    app.use(express.json());
    app.use('/driver', driverRoutes);
    app.use(errorHandler);
    server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${server.address().port}/driver`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await db.stop();
  });

  beforeEach(async () => {
    await Driver.deleteMany({});
    await Session.deleteMany({});
    await Setting.deleteMany({});
    await Setting.create({ companyBankDetails: { accountNumber: '123456789', ifsc: 'ABCD0123456' } });
  });

  const submit = (token, { amount = '199', utr = 'UTR000000001' } = {}) => {
    const form = new FormData();
    form.append('amount', amount);
    form.append('utr', utr);
    form.append('file', new Blob([RECEIPT_FILE], { type: 'image/jpeg' }), 'receipt.jpg');
    return fetch(`${base}/me/onboarding-fee/deposits`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });
  };

  it('refuses a deposit when no onboarding fee is due', async () => {
    const { token } = await makeDriver({ status: 'exempt', amount: 0 });
    const res = await submit(token);
    assert.equal(res.status, 409);
  });

  it('submits for review, then admin approval clears the fee and lets the driver go online', async () => {
    const { driver, token } = await makeDriver({ status: 'due', amount: 199 });

    const res = await submit(token, { amount: '199', utr: 'UTR000000199' });
    assert.equal(res.status, 201);
    const deposit = await res.json();
    assert.equal(deposit.status, 'pending');

    // Still blocked from going online until the admin approves it.
    const onlineBlocked = await fetch(`${base}/me/online`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ online: true }),
    });
    assert.equal(onlineBlocked.status, 409);

    const { driver: approved } = await approveDeposit(deposit.id, { adminEmail: 'admin@test' });
    assert.equal(approved.onboardingPayment.status, 'paid');

    const onlineOk = await fetch(`${base}/me/online`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ online: true }),
    });
    assert.equal(onlineOk.status, 200);

    const fresh = await Driver.findById(driver._id);
    assert.equal(fresh.online, true);
  });

  it('a rejected deposit frees its UTR for resubmission', async () => {
    const { token } = await makeDriver({ status: 'due', amount: 199 });

    const first = await submit(token, { amount: '199', utr: 'UTR000000777' });
    const deposit = await first.json();
    await rejectDeposit(deposit.id, { adminEmail: 'admin@test', note: 'Amount does not match' });

    const second = await submit(token, { amount: '199', utr: 'UTR000000777' });
    assert.equal(second.status, 201);
  });
});
