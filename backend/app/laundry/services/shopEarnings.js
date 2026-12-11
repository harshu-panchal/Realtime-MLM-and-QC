/**
 * What shops earn: the item total of each delivered, paid order, less anything
 * refunded, the platform's commission and its GST. Offer discounts are the
 * platform's cost, and fees stay with the platform — except a leg a seller's
 * own driver handled: the seller collected that fee, so it is added to what
 * they are owed, and commission is taken on it too.
 */
import mongoose from 'mongoose';
import { Order } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { Shop } from '../models/Shop.js';
import { ShopPayout } from '../models/ShopPayout.js';
import { ShopPayoutRequest } from '../models/ShopPayoutRequest.js';
import { SellerDriverPayout } from '../models/SellerDriverPayout.js';
import { getSettings } from '../models/Settings.js';
import { round2 } from './billing.js';
import { HttpError } from '../utils/http.js';

/**
 * `driverPaid` is this order's online-paid personal-driver legs (see
 * SellerDriverPayout): the platform now pays that driver directly out of
 * what it owes the shop, instead of leaving the shop to pay its own driver
 * out of a sum it was never actually separated from. A COD leg needs no such
 * subtraction here: the shop never received that slice to begin with — the
 * driver kept it out of the cash before handing the rest to the shop
 * (services/sellerDriverPayout.settleCollection).
 */
function orderEarning(order, driverPaid = 0) {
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
  return {
    gross,
    sellerFees: round2(sellerFees),
    rate,
    commission,
    commissionGst,
    cash,
    driverPaid: round2(driverPaid),
    net: round2(gross - commission - commissionGst - cash - driverPaid),
  };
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

/** Online-paid personal-driver payouts for these orders, summed per order code. */
async function onlineDriverPayoutsByOrder(orderCodes) {
  const rows = await SellerDriverPayout.aggregate([
    { $match: { orderId: { $in: orderCodes }, source: 'online' } },
    { $group: { _id: '$orderId', amount: { $sum: '$amount' } } },
  ]);
  return new Map(rows.map((row) => [row._id, row.amount]));
}

async function totals(orders) {
  const driverPaidByOrder = await onlineDriverPayoutsByOrder(orders.map((o) => o.code));
  const sum = { orders: orders.length, gross: 0, commission: 0, commissionGst: 0, cash: 0, driverPaid: 0, amount: 0 };
  for (const order of orders) {
    const earning = orderEarning(order, driverPaidByOrder.get(order.code) ?? 0);
    sum.gross = round2(sum.gross + earning.gross);
    sum.commission = round2(sum.commission + earning.commission);
    sum.commissionGst = round2(sum.commissionGst + earning.commissionGst);
    sum.cash = round2(sum.cash + earning.cash);
    sum.driverPaid = round2(sum.driverPaid + earning.driverPaid);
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
  const sum = await totals(await owedOrders({ 'shop.id': shop._id }));
  return round2(Math.max(-sum.amount, 0));
}

/**
 * Recomputes whether a shop's outstanding commission has reached the admin's
 * settlement threshold, and saves the result on the shop. 0 means no
 * threshold is enforced. Called after delivery/payment and after a payout.
 * Also recomputes the softer warn threshold (below the hold one), so a shop
 * sees it coming before it is actually blocked; `hold` always wins when both
 * would otherwise be true.
 */
async function recomputeCommissionHold(shop) {
  const settings = await getSettings();
  const threshold = settings.assignment.commissionSettlementThreshold;
  const warnThreshold = settings.assignment.commissionWarnThreshold;
  const outstanding = await outstandingCommission(shop);
  const hold = threshold > 0 && outstanding >= threshold;
  const warn = !hold && warnThreshold > 0 && outstanding >= warnThreshold;
  if (hold !== shop.commissionHold || warn !== shop.commissionWarn) {
    await Shop.updateOne({ _id: shop._id }, { commissionHold: hold, commissionWarn: warn });
    shop.commissionHold = hold;
    shop.commissionWarn = warn;
  }
  return { outstanding, threshold, warnThreshold, hold, warn };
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
      const sum = await totals(orders);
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
      // The online personal-driver legs just withheld from this payout are
      // now actually settled — the driver gets paid out of what the shop no
      // longer receives.
      await SellerDriverPayout.updateMany(
        { orderId: { $in: orders.map((o) => o.code) }, source: 'online', status: 'pending' },
        { status: 'settled', settledAt: new Date(), shopPayout: payout._id },
        { session },
      );
      if (afterPaid) await afterPaid(payout, session);
      created = payout;
    });
  } finally {
    await session.endSession();
  }
  await recomputeCommissionHold(shop).catch((err) => console.warn('Commission hold recompute failed:', err.message));
  return created;
}

/**
 * Called after an online-paid order is delivered, for a shop that was on
 * commission hold: a COD-heavy shop's commission debt otherwise only clears
 * when the shop manually asks for (or the admin approves) a payout, even
 * though fresh online revenue sitting in the very same unsettled-orders list
 * (owedOrders covers COD and online together) is already enough to cover it.
 * Settles automatically the moment it is, instead of leaving the shop
 * blocked until someone remembers to request one.
 */
async function autoSettleIfCovered(shop) {
  if (!shop.commissionHold) return null;
  const owed = await totals(await owedOrders({ 'shop.id': shop._id }));
  if (owed.amount <= 0) return null;
  return payShop(shop, { reference: 'Automatic settlement (commission hold cleared)', paidBy: 'system' });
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

  const owed = await totals(await owedOrders({ 'shop.id': shop._id }));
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

/**
 * The shop's lifetime summary: every delivered, paid booking ever made for
 * it, whether already settled (in ShopPayout, not just the most recent ones)
 * or still sitting unpaid (`owed`) — so the counts don't miss anything once
 * there are more than the payout history's display limit.
 */
async function lifetimeTotals(shop, owed) {
  const [settled] = await ShopPayout.aggregate([
    { $match: { shop: shop._id } },
    {
      $group: {
        _id: null,
        orders: { $sum: '$orders' },
        gross: { $sum: '$gross' },
        commission: { $sum: { $add: ['$commission', '$commissionGst'] } },
      },
    },
  ]);
  return {
    orders: (settled?.orders ?? 0) + owed.orders,
    earned: round2((settled?.gross ?? 0) + owed.gross),
    commissionPaid: round2((settled?.commission ?? 0) + owed.commission + owed.commissionGst),
  };
}

export { orderEarning, sellerDriverPayout, totals, owedOrders, payShop, outstandingCommission, recomputeCommissionHold, autoSettleIfCovered, requestShopPayout, approveShopPayoutRequest, rejectShopPayoutRequest, lifetimeTotals };
