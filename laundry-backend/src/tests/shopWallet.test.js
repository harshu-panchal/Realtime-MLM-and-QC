// The seller wallet: what the shop still owes the admin is the ledger's net
// balance against it, not its cumulative commission regardless of revenue.
// Runs on a temporary in-memory database.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const { Shop } = require('../models/Shop');
const { Order } = require('../models/Order');
const { outstandingCommission, payShop } = require('../services/shopEarnings');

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
});
