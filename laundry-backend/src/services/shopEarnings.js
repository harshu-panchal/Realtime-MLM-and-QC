/**
 * What shops earn: the item total of each delivered, paid order, less anything
 * refunded, the platform's commission and its GST. Offer discounts are the
 * platform's cost, and fees stay with the platform — except a leg a seller's
 * own driver handled: the seller collected that fee, so it is added to what
 * they are owed, and commission is taken on it too.
 */
const mongoose = require('mongoose');
const { Order } = require('../models/Order');
const { Job } = require('../models/Job');
const { Shop } = require('../models/Shop');
const { ShopPayout } = require('../models/ShopPayout');
const { ShopPayoutRequest } = require('../models/ShopPayoutRequest');
const { getSettings } = require('../models/Settings');
const { round2 } = require('./billing');
const { HttpError } = require('../utils/http');

function orderEarning(order) {
  const base = Math.max(order.subtotal - (order.refunded ?? 0), 0);
  // Added to the commission base only for a leg the seller's own driver
  // handled; an independent driver's leg fee stays with the platform.
  const sellerFees =
    (order.assignment?.driverType === 'personal' ? (order.pickupFee ?? 0) : 0) +
    (order.returnAssignment?.driverType === 'personal' ? (order.deliveryFee ?? 0) : 0);
  const gross = round2(base + sellerFees);
  // Both rates were fixed when the order was booked.
  const rate = order.shop?.commissionRate ?? 0;
  const commission = round2((gross * rate) / 100);
  const commissionGst = round2((commission * (order.shop?.commissionGstRate ?? 0)) / 100);
  // Below zero when the shop took more cash at the door than its share.
  const cash = order.shopCash ?? 0;
  return { gross, sellerFees: round2(sellerFees), rate, commission, commissionGst, cash, net: round2(gross - commission - commissionGst - cash) };
}

/**
 * What a shop owes its own drivers for this order's legs — informational
 * only; the platform never disburses it, the seller settles it outside the
 * app (services/billing.js sellerDriverPay).
 */
async function sellerDriverPayout(orderCode) {
  const jobs = await Job.find({ orderId: orderCode, assignmentType: 'personal', status: 'done' }).select('pay earning');
  return round2(jobs.reduce((sum, job) => sum + (job.pay?.gross ?? job.earning ?? 0), 0));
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

/** What a shop currently owes the platform in commission (+ its GST), unsettled. */
/**
 * What the shop must pay the admin to clear its ledger: the unsettled orders'
 * net balance (`totals().amount`, negative when the shop owes more commission
 * than its share of what it has already collected), as a positive amount, or
 * 0 when the balance is in the shop's favour (the admin owes the shop instead,
 * settled the normal way, not through this "pay to admin" flow).
 */
async function outstandingCommission(shop) {
  const sum = totals(await owedOrders({ 'shop.id': shop._id }));
  return round2(Math.max(-sum.amount, 0));
}

/**
 * Recomputes whether a shop's outstanding commission has reached the admin's
 * settlement threshold, and saves the result on the shop. 0 means no
 * threshold is enforced. Called after delivery/payment and after a payout.
 */
async function recomputeCommissionHold(shop) {
  const settings = await getSettings();
  const threshold = settings.assignment.commissionSettlementThreshold;
  const outstanding = await outstandingCommission(shop);
  const hold = threshold > 0 && outstanding >= threshold;
  if (hold !== shop.commissionHold) {
    await Shop.updateOne({ _id: shop._id }, { commissionHold: hold });
    shop.commissionHold = hold;
  }
  return { outstanding, threshold, hold };
}

/**
 * Records a settlement with a shop. When `expected` is given, aborts if the
 * balance changed since the caller last looked. A negative amount is money
 * received from the shop unless `requirePositive` is set.
 */
async function payShop(
  shop,
  { expected = null, requirePositive = false, reference, paidBy, beforePay = null, afterPaid = null },
) {
  const session = await mongoose.startSession();
  let created;
  try {
    await session.withTransaction(async () => {
      if (beforePay) await beforePay(session);
      const orders = await owedOrders({ 'shop.id': shop._id }, session);
      const sum = totals(orders);
      if (requirePositive && sum.amount <= 0) {
        throw new HttpError(
          409,
          sum.amount < 0
            ? 'This shop now owes commission — reject this request instead'
            : 'There is nothing owed to this shop',
        );
      }
      if (!sum.amount) throw new HttpError(409, 'There is nothing to settle with this shop');
      if (expected !== null && expected !== undefined && Math.abs(sum.amount - expected) > 0.001) {
        throw new HttpError(409, 'The amount has changed. Check it and try again.');
      }

      const [payout] = await ShopPayout.create([{ shop: shop._id, ...sum, reference, paidBy, at: new Date() }], {
        session,
      });
      const { modifiedCount } = await Order.updateMany(
        { _id: { $in: orders.map((o) => o._id) }, shopPayout: null },
        { shopPayout: payout._id },
        { session },
      );
      if (modifiedCount !== orders.length) throw new HttpError(409, 'Another change was just made. Try again.');
      if (afterPaid) await afterPaid(payout, session);
      created = payout;
    });
  } finally {
    await session.endSession();
  }
  await recomputeCommissionHold(shop).catch((err) => console.warn('Commission hold recompute failed:', err.message));
  return created;
}

/** Shop asks to be paid everything owed so far; one pending request at a time,
 * and no more often than the admin's configured cooldown. */
async function requestShopPayout(shop) {
  const existing = await ShopPayoutRequest.findOne({ shop: shop._id, status: 'pending' });
  if (existing) throw new HttpError(409, 'A payout request is already pending');

  const settings = await getSettings();
  const cooldownDays = settings.assignment.payoutRequestCooldownDays;
  if (cooldownDays > 0) {
    const last = await ShopPayoutRequest.findOne({ shop: shop._id }).sort({ requestedAt: -1 });
    if (last) {
      const next = new Date(last.requestedAt.getTime() + cooldownDays * 24 * 60 * 60 * 1000);
      if (next > new Date()) {
        throw new HttpError(
          429,
          `You can request a payout again on ${next.toLocaleDateString('en-IN')}`,
        );
      }
    }
  }

  const owed = totals(await owedOrders({ 'shop.id': shop._id }));
  if (owed.amount <= 0) throw new HttpError(409, 'Nothing is owed to you yet');

  return ShopPayoutRequest.create({ shop: shop._id, amount: owed.amount, orders: owed.orders });
}

/** Admin approves a pending request: pays the shop everything currently owed. */
async function approveShopPayoutRequest(request, { paidBy, expected = null } = {}) {
  const shop = await Shop.findById(request.shop);
  if (!shop) throw new HttpError(404, 'Shop not found');
  const decidedAt = new Date();
  let updated;
  const payout = await payShop(shop, {
    expected,
    requirePositive: true,
    reference: `Payout request ${request._id}`,
    paidBy,
    beforePay: async (session) => {
      const pending = await ShopPayoutRequest.exists({ _id: request._id, status: 'pending' }).session(session);
      if (!pending) throw new HttpError(409, 'This request has already been decided');
    },
    afterPaid: async (created, session) => {
      updated = await ShopPayoutRequest.findOneAndUpdate(
        { _id: request._id, status: 'pending' },
        { status: 'approved', decidedAt, decidedBy: paidBy, payout: created._id },
        { returnDocument: 'after', session },
      );
      if (!updated) throw new HttpError(409, 'This request has already been decided');
    },
  });
  if (updated && typeof request.set === 'function') request.set(updated.toObject());
  return payout;
}

/** Admin rejects a pending request; the shop can request again later. */
async function rejectShopPayoutRequest(request, { decidedBy }) {
  request.set({ status: 'rejected', decidedAt: new Date(), decidedBy });
  await request.save();
}

module.exports = {
  orderEarning,
  sellerDriverPayout,
  totals,
  owedOrders,
  payShop,
  outstandingCommission,
  recomputeCommissionHold,
  requestShopPayout,
  approveShopPayoutRequest,
  rejectShopPayoutRequest,
};
