// The main API's laundry gateway (app/routes/laundryGatewayRoutes.js): main-app
// logins reach the laundry module in-process, and nothing a client sends can pose
// as the gateway. Runs on a temporary in-memory database, never the real one.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');

const {
  laundryAdminGateway,
  laundryCustomerGateway,
  laundryDriverGateway,
  laundrySellerGateway,
  laundryMediaGateway,
} = await import('../../routes/laundryGatewayRoutes.js');
const { default: Admin } = await import('../../models/admin.js');
const { default: Customer } = await import('../../models/customer.js');
const { Customer: LaundryCustomer } = await import('../models/Customer.js');

const PHONE = '9876543210';

let db;
let server;
let base;
let adminToken;
let customerToken;

async function call(path, { token, headers = {} } = {}) {
  const res = await fetch(`${base}${path}`, {
    headers: { ...headers, ...(token && { Authorization: `Bearer ${token}` }) },
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

describe('Laundry gateway in the main API', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('laundry_gateway_test'));

    // Raw inserts: only the fields the gateway reads.
    const admin = await Admin.collection.insertOne({ email: 'ops@example.com', role: 'admin' });
    const customer = await Customer.collection.insertOne({
      name: 'Asha',
      phone: PHONE,
      verifiedPhone: PHONE,
      isActive: true,
    });
    adminToken = jwt.sign({ id: String(admin.insertedId), role: 'admin' }, process.env.JWT_SECRET);
    customerToken = jwt.sign({ id: String(customer.insertedId), role: 'customer' }, process.env.JWT_SECRET);

    const app = express();
    app.use('/api/laundry-admin', laundryAdminGateway);
    app.use('/api/laundry-app', laundryCustomerGateway);
    app.use('/api/laundry-driver', laundryDriverGateway);
    app.use('/api/laundry-seller', laundrySellerGateway);
    app.use('/api/laundry-media', laundryMediaGateway);
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await db.stop();
  });

  it('lets a main-app admin use the laundry admin API', async () => {
    const res = await call('/api/laundry-admin/zones', { token: adminToken });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  });

  it('refuses the laundry admin API without an admin login', async () => {
    assert.equal((await call('/api/laundry-admin/zones')).status, 401);
    assert.equal((await call('/api/laundry-admin/zones', { token: customerToken })).status, 403);
  });

  it('ignores the old gateway headers sent by a client', async () => {
    const spoof = { 'x-gateway-key': 'x'.repeat(64), 'x-gateway-role': 'admin', 'x-admin-email': 'evil@example.com' };
    // Driver and seller routes skip the main-app login, so they are where a spoof would land.
    const res = await call('/api/laundry-seller/me', { headers: spoof });
    assert.equal(res.status, 401);
  });

  it("keeps admins out of the laundry module's own login and out of other APIs", async () => {
    assert.equal((await call('/api/laundry-admin/auth/login', { token: adminToken })).status, 404);
    assert.equal((await call('/api/laundry-admin/%2e%2e/customer/me', { token: adminToken })).status, 404);
  });

  it('signs a main-app customer in to laundry by their verified phone', async () => {
    const res = await call('/api/laundry-app/me', { token: customerToken });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const account = await LaundryCustomer.findOne({ phone: PHONE }).lean();
    assert.ok(account, 'laundry account created');
    assert.equal(account.name, 'Asha');
    assert.equal(LaundryCustomer.collection.collectionName, 'laundry_customers');
  });

  it('passes drivers and sellers to the laundry login', async () => {
    assert.equal((await call('/api/laundry-driver/me')).status, 401);
    assert.equal((await call('/api/laundry-seller/me')).status, 401);
  });

  it('serves the public banner list', async () => {
    const res = await call('/api/laundry-media/banners');
    assert.equal(res.status, 200, JSON.stringify(res.body));
  });
});
