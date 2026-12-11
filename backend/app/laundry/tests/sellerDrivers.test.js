// Seller personal drivers: invitations, acceptance and removal, over the real APIs
// on a temporary in-memory database.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.USE_MOCK_OTP = 'true';

import express from 'express';
import mongoose from 'mongoose';
const { MongoMemoryServer } = __mongodb_memory_server;

import { notFound, errorHandler } from '../middleware/errors.js';
import { Shop, ShopSession } from '../models/Shop.js';
import { Driver } from '../models/Driver.js';
import { Session } from '../models/Session.js';
import { Zone } from '../models/Zone.js';
import { SellerDriverLink } from '../models/SellerDriverLink.js';
import { AppNotification } from '../models/AppNotification.js';
import { getSettings, Settings } from '../models/Settings.js';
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
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body && { 'content-type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  const data = response.status === 204 ? null : await response.json();
  return { status: response.status, data };
}

async function shopLogin(shop) {
  const token = crypto.randomBytes(24).toString('base64url');
  await ShopSession.create({ tokenHash: sha256(token), shop: shop._id, expiresAt: new Date(Date.now() + 3600_000) });
  return token;
}
async function driverLogin(driver) {
  const token = crypto.randomBytes(24).toString('base64url');
  await Session.create({ tokenHash: sha256(token), driver: driver._id, expiresAt: new Date(Date.now() + 3600_000) });
  return token;
}

describe('Seller personal drivers', () => {
  before(async () => {
    db = await MongoMemoryServer.create();
    await mongoose.connect(db.getUri('seller_drivers_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

    const app = express();
    app.use(express.json());
    app.use('/api/seller', __seller);
    app.use('/api/driver', __driver);
    app.use(notFound);
    app.use(errorHandler);
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    base = `http://127.0.0.1:${server.address().port}/api`;

    who.zone = await Zone.create({ name: 'Vijay Nagar' });
    who.shop = await Shop.create({ phone: '9000000010', ownerName: 'Asha', name: 'Asha Laundry', status: 'approved' });
    who.otherShop = await Shop.create({ phone: '9000000011', ownerName: 'Bina', name: 'Bina Laundry', status: 'approved' });
    who.draftShop = await Shop.create({ phone: '9000000012', ownerName: 'Chet' });
    who.shopToken = await shopLogin(who.shop);
    who.otherShopToken = await shopLogin(who.otherShop);
    who.draftToken = await shopLogin(who.draftShop);
  });

  after(async () => {
    server.close();
    await mongoose.disconnect();
    await db.stop();
  });

  const invite = (extra = {}, token = who.shopToken) =>
    call('/seller/drivers', {
      token,
      body: { name: 'Ravi Kumar', phone: '98765 43210', vehicleType: 'two_wheeler', vehiclePlate: 'mp09ab1234', ...extra },
    });

  it('invites a number that has no account yet, without creating a driver', async () => {
    const { status, data } = await invite({ zones: [String(who.zone._id)] });
    assert.equal(status, 201);
    assert.equal(data.drivers.length, 1);
    const [row] = data.drivers;
    assert.equal(row.registered, false);
    assert.equal(row.verification, 'not_registered');
    assert.equal(row.usable, false);
    assert.equal(await Driver.countDocuments({ phone: '9876543210' }), 0);
  });

  it('refuses a duplicate invitation, bad zones and a shop that is not approved', async () => {
    assert.equal((await invite()).status, 409);
    assert.equal((await invite({ phone: '9876500000', zones: ['nope'] })).status, 400);
    assert.equal((await invite({ phone: '9876500001', zones: [String(new mongoose.Types.ObjectId())] })).status, 400);
    assert.equal((await invite({ phone: '9876500002' }, who.draftToken)).status, 403);
  });

  it('only lets the invited number answer, and only once', async () => {
    who.driver = await Driver.create({ name: 'Ravi', phone: '9876543210' });
    who.driverToken = await driverLogin(who.driver);
    const stranger = await Driver.create({ name: 'Sam', phone: '9111122222' });
    const strangerToken = await driverLogin(stranger);

    const mine = await call('/driver/sellers', { token: who.driverToken });
    assert.equal(mine.data.invitations.length, 1);
    assert.equal(mine.data.invitations[0].shopName, 'Asha Laundry');
    assert.equal((await call('/driver/sellers', { token: strangerToken })).data.invitations.length, 0);

    const id = mine.data.invitations[0].id;
    assert.equal((await call(`/driver/sellers/${id}/accept`, { token: strangerToken, body: {} })).status, 404);
    const accepted = await call(`/driver/sellers/${id}/accept`, { token: who.driverToken, body: {} });
    assert.equal(accepted.data.sellers.length, 1);
    assert.equal((await call(`/driver/sellers/${id}/accept`, { token: who.driverToken, body: {} })).status, 404);
  });

  it('stays unusable until an admin approves the driver', async () => {
    let [row] = (await call('/seller/drivers', { token: who.shopToken })).data.drivers;
    assert.equal(row.invitation, 'accepted');
    assert.equal(row.verification, 'pending');
    assert.equal(row.usable, false);

    await Driver.updateOne({ _id: who.driver._id }, { status: 'approved' });
    [row] = (await call('/seller/drivers', { token: who.shopToken })).data.drivers;
    assert.equal(row.usable, true);

    await Driver.updateOne({ _id: who.driver._id }, { status: 'blocked' });
    [row] = (await call('/seller/drivers', { token: who.shopToken })).data.drivers;
    assert.equal(row.usable, false);
    await Driver.updateOne({ _id: who.driver._id }, { status: 'approved' });
  });

  it('does not show one seller’s drivers to another, and cannot remove them', async () => {
    assert.equal((await call('/seller/drivers', { token: who.otherShopToken })).data.drivers.length, 0);
    const link = await SellerDriverLink.findOne({ shop: who.shop._id });
    assert.equal((await call(`/seller/drivers/${link.id}`, { token: who.otherShopToken, method: 'DELETE' })).status, 404);
  });

  it('removing the link keeps the driver account, and the seller can invite again', async () => {
    const link = await SellerDriverLink.findOne({ shop: who.shop._id, status: 'active' });
    const removed = await call(`/seller/drivers/${link.id}`, { token: who.shopToken, method: 'DELETE' });
    assert.equal(removed.data.drivers.length, 0);
    assert.ok(await Driver.exists({ _id: who.driver._id }));
    const again = await invite();
    assert.equal(again.status, 201);
    assert.equal(again.data.drivers[0].registered, true);
    const notif = await AppNotification.findOne({ audience: 'driver', owner: who.driver._id, type: 'driver.invited' });
    assert.ok(notif, 'notifies the invited driver in-app');
  });

  it('lets a driver decline, and leave a seller', async () => {
    const [{ id }] = (await call('/driver/sellers', { token: who.driverToken })).data.invitations;
    await call(`/driver/sellers/${id}/decline`, { token: who.driverToken, body: {} });
    assert.equal((await call('/seller/drivers', { token: who.shopToken })).data.drivers.length, 0);

    await invite();
    const [{ id: next }] = (await call('/driver/sellers', { token: who.driverToken })).data.invitations;
    await call(`/driver/sellers/${next}/accept`, { token: who.driverToken, body: {} });
    const left = await call(`/driver/sellers/${next}`, { token: who.driverToken, method: 'DELETE' });
    assert.equal(left.data.sellers.length, 0);
  });

  it('cannot invite a blocked driver, or anyone when personal drivers are off', async () => {
    await Driver.create({ name: 'Bad', phone: '9333344444', status: 'blocked' });
    assert.equal((await invite({ phone: '9333344444' })).status, 409);

    await Settings.updateOne({ key: 'main' }, { 'assignment.personalDriversEnabled': false });
    assert.equal((await invite({ phone: '9444455555' })).status, 403);
    await Settings.updateOne({ key: 'main' }, { 'assignment.personalDriversEnabled': true });
  });

  it('limits registration to invited numbers when self-registration is off', async () => {
    await Settings.updateOne({ key: 'main' }, { 'assignment.driverSelfRegistration': false });
    const register = (phone) => call('/driver/auth/register', { body: { phone, name: 'New Person', otp: '1234' } });

    await call('/driver/auth/otp', { body: { phone: '9555566666' } });
    assert.equal((await register('9555566666')).status, 403);

    assert.equal((await invite({ phone: '919666677777' })).status, 201);
    await call('/driver/auth/otp', { body: { phone: '9666677777' } });
    const reg = await register('9666677777');
    assert.equal(reg.status, 201);
    const mineAfterReg = await call('/driver/sellers', { token: reg.data.token });
    assert.equal(mineAfterReg.data.invitations.length, 1);

    await Settings.updateOne({ key: 'main' }, { 'assignment.driverSelfRegistration': true });
    await call('/driver/auth/otp', { body: { phone: '9555566666' } });
    assert.equal((await register('9555566666')).status, 201);
  });

  it('keeps unapproved drivers offline', async () => {
    const fresh = await Driver.create({ name: 'Pending', phone: '9777788888' });
    const token = await driverLogin(fresh);
    const res = await call('/driver/me/online', { token, method: 'PATCH', body: { online: true } });
    assert.equal(res.status, 403);
  });
});
