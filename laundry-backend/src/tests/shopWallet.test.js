// The seller wallet: what the shop still owes the admin is the ledger's net
// balance against it, not its cumulative commission regardless of revenue.
// Runs on a temporary in-memory database.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const { errorHandler } = require('../middleware/errors');
const sellerRoutes = require('../routes/seller');
const { Shop, ShopSession } = require('../models/Shop');
const { Order, STAGE } = require('../models/Order');
const { Settings, getSettings } = require('../models/Settings');
const { sha256 } = require('../utils/otp');
const { outstandingCommission, payShop, recomputeCommissionHold } = require('../services/shopEarnings');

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
    await ShopSession.deleteMany({});
    await Settings.deleteMany({});
    shop = await Shop.create({ phone: `9${(seq += 1)}0000000`.slice(0, 10), ownerName: 'S', name: 'Shop', status: 'approved' });
  });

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

  it('seller endpoints expose commissionHold on /me and /orders and unblock accepting immediately after /earnings/pay/verify', async () => {
    const settings = await getSettings();
    settings.assignment.commissionSettlementThreshold = 100;
    await settings.save();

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

      const init = await (await fetch(`${base}/earnings/pay/init`, { method: 'POST', headers: auth })).json();
      assert.equal(init.amount, 150);

      const verifyRes = await fetch(`${base}/earnings/pay/verify`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({
          gatewayOrderId: init.gatewayOrderId,
          gatewayPaymentId: init.demoPaymentId ?? 'PG_TEST_1',
          expected: init.amount,
        }),
      });
      assert.equal(verifyRes.status, 200);
      const verified = await verifyRes.json();
      assert.equal(verified.commissionHold, false);
      assert.equal(verified.outstandingCommission, 0);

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
});
