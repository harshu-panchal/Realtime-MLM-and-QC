/**
 * What shops earn: the item total of each delivered, paid order, less anything
 * refunded, the platform's commission and its GST. Offer discounts are the
 * platform's cost, and fees stay with the platform.
 */
const mongoose = require('mongoose');
const { Order } = require('../models/Order');
const { ShopPayout } = require('../models/ShopPayout');
const { round2 } = require('./billing');
const { HttpError } = require('../utils/http');

function orderEarning(order) {
  const gross = round2(Math.max(order.subtotal - (order.refunded ?? 0), 0));
  // Both rates were fixed when the order was booked.
  const rate = order.shop?.commissionRate ?? 0;
  const commission = round2((gross * rate) / 100);
  const commissionGst = round2((commission * (order.shop?.commissionGstRate ?? 0)) / 100);
  // Below zero when the shop took more cash at the door than its share.
  const cash = order.shopCash ?? 0;
  return { gross, rate, commission, commissionGst, cash, net: round2(gross - commission - commissionGst - cash) };
}

function totals(orders) {
  const sum = { orders: orders.length, gross: 0, commission: 0, commissionGst: 0, cash: 0, amount: 0 };
  for (const order of orders) {
    const earning = orderEarning(order);
    sum.gross = round2(sum.gross + earning.gross);
    sum.commission = round2(sum.commission + earning.commission);
    sum.commissionGst = round2(sum.commissionGst + earning.commissionGst);
    sum.cash = round2(sum.cash + earning.cash);
    sum.amount = round2(sum.amount + earning.net);
  }
  return sum;
}

const owedOrders = (filter, session) =>
  Order.find({
    'shop.id': { $exists: true },
    ...filter,
    cancelled: false,
    deliveredAt: { $ne: null },
    'payment.paid': true,
    shopPayout: null,
  })
    .sort({ deliveredAt: -1 })
    .session(session ?? null);

/**
 * Records a settlement with a shop, if the balance still matches `expected`.
 * A negative amount is money received from the shop.
 */
async function payShop(shop, { expected, reference, paidBy }) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const orders = await owedOrders({ 'shop.id': shop._id }, session);
      const sum = totals(orders);
      if (!sum.amount) throw new HttpError(409, 'There is nothing to settle with this shop');
      if (sum.amount !== expected) throw new HttpError(409, 'The amount has changed. Check it and try again.');

      const [payout] = await ShopPayout.create([{ shop: shop._id, ...sum, reference, paidBy, at: new Date() }], {
        session,
      });
      const { modifiedCount } = await Order.updateMany(
        { _id: { $in: orders.map((o) => o._id) }, shopPayout: null },
        { shopPayout: payout._id },
        { session },
      );
      if (modifiedCount !== orders.length) throw new HttpError(409, 'Another change was just made. Try again.');
    });
  } finally {
    await session.endSession();
  }
}

module.exports = { orderEarning, totals, owedOrders, payShop };
