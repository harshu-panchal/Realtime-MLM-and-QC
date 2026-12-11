import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';

import { MongoMemoryReplSet } from 'mongodb-memory-server';

import { notFound, errorHandler } from '../middleware/errors.js';
import adminRoutes from '../routes/admin/index.js';
import { router as contentRoutes } from '../routes/content.js';
import { Admin, AdminSession } from '../models/Admin.js';
import { Settings, getSettings } from '../models/Settings.js';
import { hashPassword } from '../utils/password.js';
import { sha256 } from '../utils/otp.js';

let memoryDb;
const RUN = `C${Date.now().toString(36).toUpperCase()}`;

let server;
let baseUrl;
let adminId;
let adminToken;
let originalSettings;

async function api(path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, data: json };
}

describe('Terms & Conditions and Support & Helpline (User vs Driver)', () => {
  before(async () => {
    // A temporary in-memory database, never the real one.
    memoryDb = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(memoryDb.getUri('laundry_content_test'));

    const existingSettings = await getSettings();
    originalSettings = existingSettings.toObject();

    const adminCreds = await hashPassword('ContentTestPass#2026');
    const admin = await Admin.create({
      email: `content.test.${RUN.toLowerCase()}@example.com`,
      ...adminCreds,
    });
    adminId = admin._id;
    adminToken = crypto.randomBytes(24).toString('base64url');
    await AdminSession.create({
      tokenHash: sha256(adminToken),
      admin: admin._id,
      expiresAt: new Date(Date.now() + 3600_000),
    });

    const app = express();
    app.use(express.json());
    app.use('/api/content', contentRoutes);
    app.use('/api/admin', adminRoutes);
    app.use(notFound);
    app.use(errorHandler);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (originalSettings) {
      await Settings.updateOne(
        { key: 'main' },
        { $set: { legalAndSupport: originalSettings.legalAndSupport } },
      );
    }
    if (adminId) {
      await Promise.all([
        AdminSession.deleteMany({ admin: adminId }),
        Admin.deleteOne({ _id: adminId }),
      ]);
    }
    await mongoose.disconnect();
    await memoryDb?.stop();
  });

  it('serves separate user and driver content publicly and rejects unknown audience', async () => {
    const [userRes, driverRes, badRes] = await Promise.all([
      api('/api/content/user'),
      api('/api/content/driver'),
      api('/api/content/partner'),
    ]);

    assert.equal(userRes.status, 200);
    assert.equal(userRes.data.audience, 'user');
    assert.ok(userRes.data.termsTitle);
    assert.ok(Array.isArray(userRes.data.termsSections));

    assert.equal(driverRes.status, 200);
    assert.equal(driverRes.data.audience, 'driver');
    assert.ok(driverRes.data.termsTitle);
    assert.ok(Array.isArray(driverRes.data.termsSections));

    assert.equal(badRes.status, 404);
  });

  it('requires admin authentication on /api/admin/content routes', async () => {
    const getUnauth = await api('/api/admin/content');
    const putUnauth = await api('/api/admin/content/user', {
      method: 'PUT',
      body: { termsTitle: 'Unauth' },
    });

    assert.equal(getUnauth.status, 401);
    assert.equal(putUnauth.status, 401);
  });

  it('updates user and driver Terms & Support independently from admin', async () => {
    const beforeAdmin = await api('/api/admin/content', { token: adminToken });
    assert.equal(beforeAdmin.status, 200);
    assert.ok(beforeAdmin.data.user);
    assert.ok(beforeAdmin.data.driver);

    const userPayload = {
      termsTitle: `Customer Terms ${RUN}`,
      termsSections: [
        { heading: 'Garment Care', body: `User care rule ${RUN}` },
      ],
      privacyPolicy: `Customer privacy policy ${RUN}`,
      supportTitle: `Customer Care ${RUN}`,
      helplinePhone: '+91 98765 00001',
      whatsappNumber: '+91 98765 00001',
      supportEmail: `care.${RUN.toLowerCase()}@freshfold.in`,
      supportHours: 'Daily, 8 AM - 9 PM',
      officeAddress: '202 Customer Hub, Indore',
      emergencyNote: `Urgent customer pickup escalation ${RUN}`,
      faqs: [{ question: 'How do I reschedule?', answer: 'Open order details before pickup.' }],
    };

    const putUser = await api('/api/admin/content/user', {
      method: 'PUT',
      token: adminToken,
      body: userPayload,
    });
    assert.equal(putUser.status, 200);
    assert.equal(putUser.data.user.termsTitle, userPayload.termsTitle);
    assert.equal(putUser.data.user.helplinePhone, userPayload.helplinePhone);
    assert.equal(putUser.data.user.supportEmail, userPayload.supportEmail);
    assert.equal(putUser.data.user.faqs.length, 1);
    // Driver content remains untouched
    assert.equal(putUser.data.driver.termsTitle, beforeAdmin.data.driver.termsTitle);
    assert.equal(putUser.data.driver.helplinePhone, beforeAdmin.data.driver.helplinePhone);

    const driverPayload = {
      termsTitle: `Driver Partner Terms ${RUN}`,
      termsSections: [
        { heading: 'Handover Protocol', body: `Driver seal rule ${RUN}` },
        { heading: 'Settlement Cycle', body: 'Weekly payout every Wednesday.' },
      ],
      privacyPolicy: `Driver GPS & KYC policy ${RUN}`,
      supportTitle: `Dispatch Helpline ${RUN}`,
      helplinePhone: '+91 91111 22222',
      whatsappNumber: '+91 91111 33333',
      supportEmail: `dispatch.${RUN.toLowerCase()}@freshfold.in`,
      supportHours: '6 AM - 11 PM',
      officeAddress: 'Logistics Hub 4, Indore',
      emergencyNote: `Road breakdown escalation ${RUN}`,
      faqs: [{ question: 'Customer unavailable?', answer: 'Call twice and contact dispatch.' }],
    };

    const putDriver = await api('/api/admin/content/driver', {
      method: 'PUT',
      token: adminToken,
      body: driverPayload,
    });
    assert.equal(putDriver.status, 200);
    assert.equal(putDriver.data.driver.termsTitle, driverPayload.termsTitle);
    assert.equal(putDriver.data.driver.termsSections.length, 2);
    assert.equal(putDriver.data.driver.emergencyNote, driverPayload.emergencyNote);
    // User content remains untouched at what we saved above
    assert.equal(putDriver.data.user.termsTitle, userPayload.termsTitle);
    assert.equal(putDriver.data.user.helplinePhone, userPayload.helplinePhone);

    // Public endpoints reflect the exact separated payloads
    const [pubUser, pubDriver] = await Promise.all([
      api('/api/content/user'),
      api('/api/content/driver'),
    ]);
    assert.equal(pubUser.data.termsTitle, userPayload.termsTitle);
    assert.equal(pubUser.data.helplinePhone, userPayload.helplinePhone);
    assert.equal(pubDriver.data.termsTitle, driverPayload.termsTitle);
    assert.equal(pubDriver.data.helplinePhone, driverPayload.helplinePhone);
    assert.notEqual(pubUser.data.helplinePhone, pubDriver.data.helplinePhone);
  });

  it('validates fields cleanly on admin update', async () => {
    const badEmail = await api('/api/admin/content/driver', {
      method: 'PUT',
      token: adminToken,
      body: {
        termsTitle: 'Valid Title',
        termsSections: [{ heading: 'Rule', body: 'Body' }],
        privacyPolicy: 'Privacy text',
        supportTitle: 'Dispatch',
        helplinePhone: '+91 99999 88888',
        supportEmail: 'not-an-email',
      },
    });
    assert.equal(badEmail.status, 400);

    const badAudience = await api('/api/admin/content/admin', {
      method: 'PUT',
      token: adminToken,
      body: {},
    });
    assert.equal(badAudience.status, 404);
  });
});
