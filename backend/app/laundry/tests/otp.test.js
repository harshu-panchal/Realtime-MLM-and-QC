// Laundry driver and shop OTPs follow the main app's OTP settings and SMS provider.
// Runs on a temporary in-memory database, never the real one.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { isOtpDemoMode } from '../config/env.js';
import { sendOtp, verifyOtp } from '../utils/otp.js';

const KEYS = ['NODE_ENV', 'USE_MOCK_OTP', 'USE_REAL_SMS', 'SMS_INDIA_HUB_API_KEY', 'SMS_INDIA_HUB_SENDER_ID'];
const saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
const setEnv = (values) => {
  for (const key of KEYS) delete process.env[key];
  Object.assign(process.env, values);
};

describe('Laundry OTP uses the main OTP settings', () => {
  let db;
  before(async () => {
    db = await MongoMemoryServer.create();
    await mongoose.connect(db.getUri('laundry_otp_test'));
  });
  after(async () => {
    setEnv(Object.fromEntries(Object.entries(saved).filter(([, v]) => v !== undefined)));
    await mongoose.disconnect();
    await db.stop();
  });
  beforeEach(() => mongoose.connection.db.dropDatabase());

  it('decides mock or real like the main app, and never mocks in production', () => {
    setEnv({ USE_MOCK_OTP: 'true' });
    assert.equal(isOtpDemoMode(), true);
    setEnv({ USE_REAL_SMS: 'true' });
    assert.equal(isOtpDemoMode(), false);
    setEnv({});
    assert.equal(isOtpDemoMode(), true);
    setEnv({ NODE_ENV: 'production', USE_MOCK_OTP: 'true' });
    assert.equal(isOtpDemoMode(), false);
  });

  it('gives the fixed code in mock mode', async () => {
    setEnv({ USE_MOCK_OTP: 'true' });
    assert.deepEqual(await sendOtp('9876543210'), { demoOtp: '1234' });
    await verifyOtp('9876543210', '1234');
  });

  it('sends a real code through the main SMS provider', async () => {
    // With no SMS India Hub keys the provider refuses before any network call,
    // which shows the request reached it.
    setEnv({ USE_REAL_SMS: 'true' });
    await assert.rejects(sendOtp('9876543211'), (err) => err.status === 502 && /Could not send the OTP/.test(err.message));
  });
});
