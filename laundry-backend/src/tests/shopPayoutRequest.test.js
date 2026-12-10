// A shop's own ask to be paid what the platform owes it, approved or
// rejected by the admin. Runs on a temporary in-memory database.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const { Shop } = require('../models/Shop');
const { Order } = require('../models/Order');
const { ShopPayout } = require('../models/ShopPayout');
const { ShopPayoutRequest } = require('../models/ShopPayoutRequest');
const { Settings, getSettings } = require('../models/Settings');
const {
  outstandingCommission,
  requestShopPayout,
  approveShopPayoutRequest,
  rejectShopPayoutRequest,
} = require('../services/shopEarnings');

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
});
