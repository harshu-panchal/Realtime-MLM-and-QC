// The seller wallet: what the shop still owes the admin is the ledger's net
// balance against it, not its cumulative commission regardless of revenue.
// Runs on a temporary in-memory database.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;

process.env.LAUNDRY_UPLOAD_DIR = path.join(os.tmpdir(), `laundry-shop-wallet-${process.pid}`);

import { errorHandler } from '../middleware/errors.js';
import sellerRoutes from '../routes/seller/index.js';
import driverRoutes from '../routes/driver/index.js';
import { Shop, ShopSession } from '../models/Shop.js';
import { Driver } from '../models/Driver.js';
import { Session } from '../models/Session.js';
import { Order, STAGE } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { Settings, getSettings } from '../models/Settings.js';
import { sha256 } from '../utils/otp.js';
import { syncFromJob } from '../services/orders.js';
import { driverStats } from '../services/driverStats.js';
import { outstandingCommission, orderEarning, payShop, recomputeCommissionHold } from '../services/shopEarnings.js';
import { approveDeposit } from '../services/shopCommissionDeposit.js';
import Setting from '../../models/setting.js';
import __mongodb_memory_server from 'mongodb-memory-server';

let db;
let shop;
let seq = 0;

const order = (overrides) =>
  Order.create({
    code: `OC-${(seq += 1)}`,
    customer: new mongoose.Types.ObjectId(),
    customerName: 'x',
    phone: '9123456789',
    address: 'a',
    area: 'b',
    service: 'Wash',
    pieces: 1,
    subtotal: 500,
    total: 500,
    payment: { method: 'cod', paid: true },
    pickupOtp: '1111',
    deliveryOtp: '2222',
    placedAt: new Date(),
    deliveredAt: new Date(),
    cancelled: false,
    shopPayout: null,
    shop: { id: shop._id, name: shop.name, commissionRate: 10, commissionGstRate: 0 },
    ...overrides,
  });

describe('Seller wallet: outstanding commission is the net ledger balance', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('shop_wallet_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });

  after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });

  beforeEach(async () => {
    await Order.deleteMany({});
    await Job.deleteMany({});
    await ShopSession.deleteMany({});
    await Session.deleteMany({});
    await Driver.deleteMany({});
    await Settings.deleteMany({});
    await Setting.deleteMany({});
    shop = await Shop.create({ phone: `9${(seq += 1)}0000000`.slice(0, 10), ownerName: 'S', name: 'Shop', status: 'approved' });
  });

  const RECEIPT_FILE = { buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]), size: 8 };

  it('is 0 when cash collected has not pushed the shop into debt', async () => {
    // 500 subtotal, 10% commission, no cash collected: net = 500 - 50 = +450 (admin owes the shop).
    await order({ shopCash: 0 });
    assert.equal(await outstandingCommission(shop), 0);
  });

  it('is the real amount owed, not just the commission, once cash collection outweighs it', async () => {
    // Shop collected 600 cash against a 500 order with 50 commission: net = 500 - 50 - 600 = -150.
    await order({ shopCash: 600 });
    assert.equal(await outstandingCommission(shop), 150);
  });

  it('clears to 0, and the hold lifts, once that amount is paid', async () => {
    await order({ shopCash: 600 });
    const owed = await outstandingCommission(shop);
    await payShop(shop, { expected: -owed, reference: 'ref-1', paidBy: 'seller' });
    assert.equal(await outstandingCommission(shop), 0);
  });

  it('seller endpoints expose commissionHold on /me and /orders and unblock accepting once the admin approves an Add Money deposit', async () => {
    const settings = await getSettings();
    settings.assignment.commissionSettlementThreshold = 100;
    await settings.save();
    await Setting.create({ companyBankDetails: { accountNumber: '123456789', ifsc: 'ABCD0123456' } });

    // Delivered COD order leaves ₹150 owed to admin -> commissionHold becomes true.
    await order({ shopCash: 600 });
    const holdState = await recomputeCommissionHold(shop);
    assert.equal(holdState.hold, true);

    // Pending booking waiting to be accepted by the seller.
    const booking = await order({
      deliveredAt: null,
      stage: STAGE.BOOKED,
      payment: { method: 'cod', paid: false },
      pickupMethod: 'SELLER_PICKUP',
      returnMethod: 'SELLER_DELIVERY',
      sellerAcceptedAt: null,
    });

    const token = crypto.randomBytes(16).toString('hex');
    await ShopSession.create({
      tokenHash: sha256(token),
      shop: shop._id,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    const app = express();
    app.use(express.json());
    app.use('/seller', sellerRoutes);
    app.use(errorHandler);
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const base = `http://127.0.0.1:${server.address().port}/seller`;
    const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };

    try {
      const meBefore = await (await fetch(`${base}/me`, { headers: auth })).json();
      assert.equal(meBefore.shop.commissionHold, true);

      const ordersBefore = await (await fetch(`${base}/orders`, { headers: auth })).json();
      assert.equal(ordersBefore.commissionHold, true);

      const blockedRes = await fetch(`${base}/orders/${booking.code}/advance`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ step: 'accept' }),
      });
      assert.equal(blockedRes.status, 403);

      const form = new FormData();
      form.append('amount', '150');
      form.append('utr', 'UTR000000150');
      form.append('file', new Blob([RECEIPT_FILE.buffer], { type: 'image/jpeg' }), 'receipt.jpg');
      const depositRes = await fetch(`${base}/earnings/deposits`, {
        method: 'POST',
        headers: { authorization: auth.authorization },
        body: form,
      });
      assert.equal(depositRes.status, 201);
      const deposit = await depositRes.json();

      // The admin checks the company bank account and approves it, which settles the shop's unpaid orders.
      const { deposit: approved } = await approveDeposit(deposit.id, { adminEmail: 'admin@test' });
      assert.equal(approved.status, 'approved');
      assert.equal(await outstandingCommission(shop), 0);

      const meAfter = await (await fetch(`${base}/me`, { headers: auth })).json();
      assert.equal(meAfter.shop.commissionHold, false);

      const ordersAfter = await (await fetch(`${base}/orders`, { headers: auth })).json();
      assert.equal(ordersAfter.commissionHold, false);

      const acceptRes = await fetch(`${base}/orders/${booking.code}/advance`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ step: 'accept' }),
      });
      assert.equal(acceptRes.status, 204);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('COD collected by a seller personal driver sets shopCash and commission owed without counting as Admin driver cash', async () => {
    const settings = await getSettings();
    settings.assignment.commissionSettlementThreshold = 50;
    await settings.save();

    const driver = await Driver.create({ name: 'Personal', phone: '9888888881', status: 'approved' });
    const dToken = crypto.randomBytes(16).toString('hex');
    await Session.create({ tokenHash: sha256(dToken), driver: driver._id, expiresAt: new Date(Date.now() + 3600_000) });

    // 500 service + 40 delivery fee handled by seller's personal driver, paid COD (540).
    const codOrder = await order({
      deliveredAt: null,
      stage: STAGE.OUT_FOR_DELIVERY,
      subtotal: 500,
      deliveryFee: 40,
      total: 540,
      payment: { method: 'cod', paid: false },
      returnAssignment: { state: 'PERSONAL_ASSIGNED', driverType: 'personal' },
    });
    const codJob = await Job.create({
      orderId: codOrder.code,
      type: 'delivery',
      driver: driver._id,
      assignmentType: 'personal',
      status: 'done',
      tripStatus: 'completed',
      day: '2026-01-01',
      dueAt: new Date(),
      closedAt: new Date(),
      customer: { name: 'x', phone: '9', address: 'a', area: 'b' },
      otp: '2222',
      payment: { method: 'cod', amount: 540, cashStatus: 'collected', collected: 540 },
    });

    await syncFromJob(codJob);

    const saved = await Order.findById(codOrder._id);
    assert.equal(saved.shopCash, 540);
    assert.equal(saved.payment.paid, true);
    // Gross = 500 + 40 = 540; 10% commission = 54; seller keeps 540 cash -> net = -54 (seller owes admin ₹54).
    assert.equal(orderEarning(saved).net, -54);
    assert.equal(await outstandingCommission(shop), 54);
    assert.equal((await Shop.findById(shop._id)).commissionHold, true);

    const statsFor = await driverStats();
    assert.equal(statsFor(driver._id).cashHeld, 0);

    const app = express();
    app.use(express.json());
    app.use('/driver', driverRoutes);
    app.use(errorHandler);
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    try {
      const history = await (
        await fetch(`http://127.0.0.1:${server.address().port}/driver/history`, {
          headers: { authorization: `Bearer ${dToken}` },
        })
      ).json();
      assert.equal(history.cash.amount, 0);
      assert.equal(history.cash.orders, 0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('COD collected by a broadcast driver stays on driver cash deposit and credits service-minus-commission to seller', async () => {
    const driver = await Driver.create({ name: 'Zone', phone: '9888888882', status: 'approved' });
    const dToken = crypto.randomBytes(16).toString('hex');
    await Session.create({ tokenHash: sha256(dToken), driver: driver._id, expiresAt: new Date(Date.now() + 3600_000) });

    // 500 service + 40 delivery fee handled by broadcast driver, paid COD (540).
    const codOrder = await order({
      deliveredAt: null,
      stage: STAGE.OUT_FOR_DELIVERY,
      subtotal: 500,
      deliveryFee: 40,
      total: 540,
      payment: { method: 'cod', paid: false },
      returnAssignment: { state: 'DRIVER_ASSIGNED', driverType: 'independent' },
    });
    const codJob = await Job.create({
      orderId: codOrder.code,
      type: 'delivery',
      driver: driver._id,
      assignmentType: 'broadcast',
      status: 'done',
      tripStatus: 'completed',
      day: '2026-01-01',
      dueAt: new Date(),
      closedAt: new Date(),
      customer: { name: 'x', phone: '9', address: 'a', area: 'b' },
      otp: '2222',
      payment: { method: 'cod', amount: 540, cashStatus: 'collected', collected: 540 },
    });

    await syncFromJob(codJob);

    const saved = await Order.findById(codOrder._id);
    assert.equal(saved.shopCash ?? 0, 0);
    // Broadcast driver deposits 540 to Admin; seller earns 500 - 10% (50) = 450.
    assert.equal(orderEarning(saved).net, 450);
    assert.equal(await outstandingCommission(shop), 0);

    const statsFor = await driverStats();
    assert.equal(statsFor(driver._id).cashHeld, 540);

    const app = express();
    app.use(express.json());
    app.use('/driver', driverRoutes);
    app.use(errorHandler);
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    try {
      const history = await (
        await fetch(`http://127.0.0.1:${server.address().port}/driver/history`, {
          headers: { authorization: `Bearer ${dToken}` },
        })
      ).json();
      assert.equal(history.cash.amount, 540);
      assert.equal(history.cash.orders, 1);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
