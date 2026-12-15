import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

process.env.USE_MOCK_OTP = 'true';
process.env.LAUNDRY_UPLOAD_DIR = path.join(os.tmpdir(), `laundry-cred-${process.pid}`);

import express from 'express';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;

import { notFound, errorHandler } from '../middleware/errors.js';
import { Shop, ShopSession } from '../models/Shop.js';
import { getSettings } from '../models/Settings.js';
import { sha256 } from '../utils/otp.js';
import __mongodb_memory_server from 'mongodb-memory-server';
import __seller from '../routes/seller/index.js';
import __driver from '../routes/driver/index.js';

let db;
let server;
let base;
const who = {};

async function call(url, { token, body, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  const data = response.status === 204 ? null : await response.json();
  return { status: response.status, data };
}

async function ok(url, options) {
  const result = await call(url, options);
  assert.ok(result.status < 300, `${url} -> ${result.status} ${JSON.stringify(result.data)}`);
  return result.data;
}

async function login(Model, fields) {
  const token = crypto.randomBytes(24).toString('base64url');
  await Model.create({ ...fields, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 3600_000) });
  return token;
}

describe('Seller-created driver credentials', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('driver_credentials_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    await getSettings();

    const app = express();
    app.use(express.json());
    app.use('/api/seller', __seller);
    app.use('/api/driver', __driver);
    app.use(notFound);
    app.use(errorHandler);
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}/api`;

    who.shop = await Shop.create({
      phone: '9000000040',
      ownerName: 'Credential Shop',
      name: 'Cred Laundry',
      status: 'approved',
      location: { lat: 0, lng: 0 },
    });
    who.shopToken = await login(ShopSession, { shop: who.shop._id });
  });

  after(async () => {
    server.close();
    await mongoose.disconnect();
    await db.stop();
  });

  it('creates a driver login, shows the password to the seller, and lets the driver log in with it', async () => {
    const created = await ok('/seller/drivers/credentials', {
      token: who.shopToken,
      body: { name: 'Ramu', phone: '9876543210', password: 'secret123' },
    });
    assert.equal(created.password, 'secret123');
    const listed = created.drivers.find((d) => d.phone === '9876543210');
    assert.equal(listed.password, 'secret123');
    assert.equal(listed.loginMethod, 'password');
    assert.equal(listed.invitation, 'accepted');

    // The driver logs in with phone + the password the seller gave them.
    const session = await ok('/driver/auth/password-login', { body: { phone: '9876543210', password: 'secret123' } });
    assert.ok(session.token);
    assert.equal(session.driver.phone, '9876543210');

    // Wrong password is rejected.
    const bad = await call('/driver/auth/password-login', { body: { phone: '9876543210', password: 'nope' } });
    assert.equal(bad.status, 401);

    // OTP login is blocked for this account.
    const otpAttempt = await call('/driver/auth/otp', { body: { phone: '9876543210' } });
    assert.equal(otpAttempt.status, 403);

    // The seller can reset the password, and the old one stops working.
    const reset = await ok(`/seller/drivers/${listed.id}/password`, {
      token: who.shopToken,
      method: 'PUT',
      body: { password: 'newpass9' },
    });
    assert.equal(reset.password, 'newpass9');
    const oldPwFails = await call('/driver/auth/password-login', { body: { phone: '9876543210', password: 'secret123' } });
    assert.equal(oldPwFails.status, 401);
    const newPwWorks = await ok('/driver/auth/password-login', { body: { phone: '9876543210', password: 'newpass9' } });
    assert.ok(newPwWorks.token);
  });

  it('rejects creating a login for a number already registered', async () => {
    await ok('/seller/drivers/credentials', {
      token: who.shopToken,
      body: { name: 'Dupe', phone: '9876500001', password: 'secret123' },
    });
    const dup = await call('/seller/drivers/credentials', {
      token: who.shopToken,
      body: { name: 'Dupe2', phone: '9876500001', password: 'secret123' },
    });
    assert.equal(dup.status, 409);
  });
});
