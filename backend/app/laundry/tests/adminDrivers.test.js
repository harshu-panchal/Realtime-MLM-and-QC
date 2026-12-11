// Admin driver management and assignment settings. Runs on a temporary database.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.ADMIN_GATEWAY_KEY = crypto.randomBytes(32).toString('hex');

import express from 'express';
import { mainApiGateway } from './helpers/mainApiGateway.js';
import mongoose from 'mongoose';
const { MongoMemoryServer } = __mongodb_memory_server;

import { notFound, errorHandler } from '../middleware/errors.js';
import { Shop } from '../models/Shop.js';
import { Driver } from '../models/Driver.js';
import { Zone } from '../models/Zone.js';
import { SellerDriverLink } from '../models/SellerDriverLink.js';
import { AssignmentAuditLog } from '../models/AssignmentAuditLog.js';
import { getSettings } from '../models/Settings.js';
import __mongodb_memory_server from 'mongodb-memory-server';
import __admin from '../routes/admin/index.js';

let db;
let server;
let base;
const admin = () => ({
  'x-gateway-key': process.env.ADMIN_GATEWAY_KEY,
  'x-gateway-role': 'admin',
  'x-admin-email': 'boss@example.com',
});

async function call(url, { body, method = body ? 'POST' : 'GET', headers = admin() } = {}) {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: { ...headers, ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, data: response.status === 204 ? null : await response.json() };
}

describe('Admin driver management', () => {
  before(async () => {
    db = await MongoMemoryServer.create();
    await mongoose.connect(db.getUri('admin_drivers_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    await getSettings();
    const app = express();
    app.use(express.json());
    app.use(mainApiGateway);
    app.use('/api/admin', __admin);
    app.use(notFound);
    app.use(errorHandler);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api`;
  });

  after(async () => {
    server.close();
    await mongoose.disconnect();
    await db.stop();
  });

  it('needs an admin login', async () => {
    assert.equal((await call('/admin/assignments/settings', { headers: {} })).status, 401);
    assert.equal((await call('/admin/assignments/drivers', { headers: {} })).status, 401);
  });

  it('reads, validates and saves the settings, and records who changed what', async () => {
    const first = await call('/admin/assignments/settings');
    assert.equal(first.status, 200);
    assert.equal(first.data.values.broadcastSeconds, 300);
    assert.ok(first.data.fields.numbers.length >= 10);

    // Out of range, wrong type, unknown key, and a default longer than the maximum.
    assert.equal((await call('/admin/assignments/settings', { method: 'PUT', body: { broadcastSeconds: 5 } })).status, 400);
    assert.equal((await call('/admin/assignments/settings', { method: 'PUT', body: { broadcastSeconds: 12.5 } })).status, 400);
    assert.equal((await call('/admin/assignments/settings', { method: 'PUT', body: { autoBroadcast: 'yes' } })).status, 400);
    assert.equal((await call('/admin/assignments/settings', { method: 'PUT', body: { nope: 1 } })).status, 400);
    assert.equal(
      (await call('/admin/assignments/settings', { method: 'PUT', body: { personalMinutesDefault: 500, personalMinutesMax: 100 } })).status,
      400,
    );
    assert.equal((await AssignmentAuditLog.countDocuments()), 0);

    const saved = await call('/admin/assignments/settings', { method: 'PUT', body: { broadcastSeconds: '120', autoBroadcast: true } });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.values.broadcastSeconds, 120);
    assert.equal(saved.data.values.autoBroadcast, true);
    assert.equal(saved.data.audit.length, 1);
    assert.equal(saved.data.audit[0].actor, 'boss@example.com');
    assert.deepEqual(saved.data.audit[0].changes.broadcastSeconds, { from: 300, to: 120 });
    assert.equal((await getSettings()).assignment.broadcastSeconds, 120);

    // Saving the same values again changes nothing and logs nothing.
    await call('/admin/assignments/settings', { method: 'PUT', body: { broadcastSeconds: 120 } });
    assert.equal(await AssignmentAuditLog.countDocuments(), 1);
  });

  it('lists drivers as personal or independent, with their review state', async () => {
    const shop = await Shop.create({ phone: '9000000050', ownerName: 'Asha', name: 'Asha Laundry', status: 'approved' });
    const mk = (n, extra = {}) => Driver.create({ name: `D${n}`, phone: `97000000${n}`, status: 'approved', ...extra });
    const personal = await mk(11);
    await mk(12);
    await mk(13, { status: 'blocked' });
    await mk(14, { status: 'pending' });
    await SellerDriverLink.create({ shop: shop._id, driver: personal._id, phone: personal.phone, name: 'D11', status: 'active' });

    const { data } = await call('/admin/assignments/drivers');
    const by = Object.fromEntries(data.drivers.map((d) => [d.name, d]));
    assert.equal(by.D11.kind, 'personal');
    assert.deepEqual(by.D11.sellers, ['Asha Laundry']);
    assert.equal(by.D12.kind, 'independent');
    assert.equal(by.D11.review, 'verified');
    assert.equal(by.D13.review, 'suspended');
    assert.equal(by.D14.review, 'pending');
  });

  it('sets the zones a driver serves, and shows zone availability', async () => {
    const zone = await Zone.create({ name: 'Vijay Nagar' });
    await Zone.create({ name: 'Palasia' });
    const covering = await Driver.create({ name: 'Zoned', phone: '9700000021', status: 'approved', online: true });
    await Driver.create({ name: 'Anywhere', phone: '9700000022', status: 'approved', online: false });

    assert.equal((await call(`/admin/assignments/drivers/${covering.id}/service`, { body: {} })).status, 400);
    assert.equal((await call(`/admin/assignments/drivers/${covering.id}/service`, { body: { serviceZones: ['nope'] } })).status, 404);
    assert.equal(
      (await call(`/admin/assignments/drivers/${covering.id}/service`, { body: { serviceZones: [new mongoose.Types.ObjectId().toString()] } })).status,
      404,
    );
    const ok = await call(`/admin/assignments/drivers/${covering.id}/service`, { body: { serviceZones: [zone.id] } });
    assert.equal(ok.status, 200);
    assert.deepEqual((await Driver.findById(covering._id)).serviceZones.map(String), [zone.id]);

    const rows = (await call('/admin/assignments/zone-availability')).data.zones;
    const vijay = rows.find((z) => z.name === 'Vijay Nagar');
    const palasia = rows.find((z) => z.name === 'Palasia');
    // The zoned driver counts only where they serve; drivers with no zones count everywhere.
    assert.equal(vijay.assignedOnly, 1);
    assert.ok(vijay.drivers > palasia.drivers);
    assert.ok(vijay.online >= 1);

    const off = await call(`/admin/assignments/drivers/${covering.id}/service`, { body: { laundryEnabled: false } });
    assert.equal(off.status, 200);
    const after = (await call('/admin/assignments/zone-availability')).data.zones.find((z) => z.name === 'Vijay Nagar');
    assert.equal(after.assignedOnly, 0);
    assert.ok((await AssignmentAuditLog.countDocuments({ action: 'driver_service_updated' })) >= 2);
  });
});
