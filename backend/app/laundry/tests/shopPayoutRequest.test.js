// A shop's own ask to be paid what the platform owes it, approved or
// rejected by the admin. Runs on a temporary in-memory database.
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
const { MongoMemoryReplSet } = __mongodb_memory_server;

import express from 'express';
import { errorHandler } from '../middleware/errors.js';
import shopAdminRoutes from '../routes/admin/shops.js';
import { Shop } from '../models/Shop.js';
import { Order } from '../models/Order.js';
import { ShopPayout } from '../models/ShopPayout.js';
import { ShopPayoutRequest } from '../models/ShopPayoutRequest.js';
import { Settings, getSettings } from '../models/Settings.js';
import { outstandingCommission, payShop, requestShopPayout, approveShopPayoutRequest, rejectShopPayoutRequest } from '../services/shopEarnings.js';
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

describe('Shop-requested payout, approved or rejected by admin', () => {
  before(async () => {
    db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(db.getUri('shop_payout_request_test'));
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });

  after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });

  beforeEach(async () => {
    await Order.deleteMany({});
    await ShopPayout.deleteMany({});
    await ShopPayoutRequest.deleteMany({});
    await Settings.deleteMany({});
    shop = await Shop.create({ phone: `9${(seq += 1)}0000000`.slice(0, 10), ownerName: 'S', name: 'Shop', status: 'approved' });
  });

  it('refuses a request when nothing is owed', async () => {
    // 500 subtotal with 600 cash collected means the shop owes the admin, not the reverse.
    await order({ shopCash: 600 });
    await assert.rejects(requestShopPayout(shop), /Nothing is owed/);
  });

  it('refuses a second request while one is pending', async () => {
    await order({});
    await requestShopPayout(shop);
    await assert.rejects(requestShopPayout(shop), /already pending/);
  });

  it('approving pays the shop and settles the orders, same as a direct payout', async () => {
    // 500 subtotal, 10% commission, no cash collected: net = 450, owed to the shop.
    await order({});
    const request = await requestShopPayout(shop);
    assert.equal(request.amount, 450);

    const payout = await approveShopPayoutRequest(request, { paidBy: 'admin@test' });
    assert.equal(payout.amount, 450);

    const updated = await ShopPayoutRequest.findById(request._id);
    assert.equal(updated.status, 'approved');
    assert.equal(String(updated.payout), String(payout._id));

    const settled = await Order.findOne({});
    assert.equal(String(settled.shopPayout), String(payout._id));
    assert.equal(await outstandingCommission(shop), 0);
  });

  it('rejecting leaves the orders unsettled so the shop can request again', async () => {
    await order({});
    const request = await requestShopPayout(shop);

    await rejectShopPayoutRequest(request, { decidedBy: 'admin@test' });
    const updated = await ShopPayoutRequest.findById(request._id);
    assert.equal(updated.status, 'rejected');

    const again = await requestShopPayout(shop);
    assert.equal(again.amount, 450);
  });

  it("admin's cooldown blocks a new request until it has elapsed, even after the last one was decided", async () => {
    const settings = await getSettings();
    settings.assignment.payoutRequestCooldownDays = 7;
    await settings.save();

    await order({});
    const request = await requestShopPayout(shop);
    await rejectShopPayoutRequest(request, { decidedBy: 'admin@test' });

    await order({});
    await assert.rejects(requestShopPayout(shop), /request a payout again/);

    // Back-date the decided request past the 7-day cooldown.
    await ShopPayoutRequest.updateOne(
      { _id: request._id },
      { requestedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) },
    );
    const again = await requestShopPayout(shop);
    assert.equal(again.amount, 900);
  });

  it('a cooldown of 0 means no limit', async () => {
    const settings = await getSettings();
    settings.assignment.payoutRequestCooldownDays = 0;
    await settings.save();

    await order({});
    const request = await requestShopPayout(shop);
    await rejectShopPayoutRequest(request, { decidedBy: 'admin@test' });

    await order({});
    const again = await requestShopPayout(shop);
    assert.equal(again.amount, 900);
  });

  it('approves and settles the current owed total when more orders complete after requesting', async () => {
    await order({});
    const request = await requestShopPayout(shop);
    assert.equal(request.amount, 450);

    // Another order completes before admin approves (now ₹900 owed across 2 orders).
    await order({});

    const payout = await approveShopPayoutRequest(request, { paidBy: 'admin@test' });
    assert.equal(payout.amount, 900);
    assert.equal(payout.orders, 2);

    const updated = await ShopPayoutRequest.findById(request._id);
    assert.equal(updated.status, 'approved');
    assert.equal(String(updated.payout), String(payout._id));

    const settled = await Order.find({ 'shop.id': shop._id });
    assert.equal(settled.every((o) => String(o.shopPayout) === String(payout._id)), true);

    await assert.rejects(approveShopPayoutRequest(request, { paidBy: 'admin@test' }), /already been decided/);
  });

  it('refuses approval without creating a negative payout if COD cash turns the shop balance negative', async () => {
    await order({});
    const request = await requestShopPayout(shop);
    assert.equal(request.amount, 450);

    // Shop collects ₹1100 cash on another ₹500 order -> net -650 -> combined balance -200.
    await order({ shopCash: 1100 });

    await assert.rejects(approveShopPayoutRequest(request, { paidBy: 'admin@test' }), /owes commission/);
    assert.equal(await ShopPayout.countDocuments({ shop: shop._id }), 0);
    assert.equal((await ShopPayoutRequest.findById(request._id)).status, 'pending');
  });

  it('direct payout still blocks stale expected amounts, while admin route shows live owed and recovers', async () => {
    await order({});
    const request = await requestShopPayout(shop);
    await order({});

    await assert.rejects(payShop(shop, { expected: 450, reference: 'utr-1', paidBy: 'admin@test' }), /amount has changed/);

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.admin = { email: 'admin@test' };
      next();
    });
    app.use('/admin/shops', shopAdminRoutes);
    app.use(errorHandler);
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const base = `http://127.0.0.1:${server.address().port}/admin/shops`;

    try {
      const stale = await fetch(`${base}/payout-requests/${request._id}/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expected: 450 }),
      });
      assert.equal(stale.status, 409);

      const listRes = await fetch(`${base}/payout-requests`);
      const list = await listRes.json();
      assert.equal(list.length, 1);
      assert.equal(list[0].requestedAmount, 450);
      assert.equal(list[0].requestedOrders, 1);
      assert.equal(list[0].amount, 900);
      assert.equal(list[0].orders, 2);

      const ok = await fetch(`${base}/payout-requests/${request._id}/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expected: list[0].amount }),
      });
      assert.equal(ok.status, 200);
      const body = await ok.json();
      assert.equal(body.payout.amount, 900);
      assert.equal(body.payout.orders, 2);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
