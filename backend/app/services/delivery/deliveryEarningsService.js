/**
 * DeliveryEarningsService
 *
 * Owns the read-side aggregations for the delivery partner's dashboard:
 *   - getDeliveryStats         ← getDeliveryStats handler
 *   - getDeliveryEarnings      ← getDeliveryEarnings handler
 *   - getDeliveryCodCashSummary ← getDeliveryCodCashSummary handler
 *
 * Framework-agnostic. Inputs are primitives; output shapes match the
 * existing HTTP response payloads byte-for-byte so frontend consumers see
 * no change.
 *
 * Throws errors with `err.statusCode` for the auth-failure cases the COD
 * summary handler used to handle inline.
 */

import mongoose from "mongoose";
import Order from "../../models/order.js";
import Transaction from "../../models/transaction.js";
import Wallet from "../../models/wallet.js";
import Delivery from "../../models/delivery.js";
import Setting from "../../models/setting.js";
import { roundCurrency } from "../../utils/money.js";
import { buildKey, getOrSet, getTTL } from "../cacheService.js";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function svcErr(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function toDeliveryBoyId(rawId) {
  if (rawId == null) {
    throw svcErr("Unauthorized", 401);
  }
  if (!mongoose.Types.ObjectId.isValid(String(rawId))) {
    throw svcErr("Invalid user id", 401);
  }
  return new mongoose.Types.ObjectId(String(rawId));
}

/**
 * Dashboard summary: total deliveries, today's earnings, incentives, cash in hand.
 * Cached for ~30s (`deliveryStats` TTL) to absorb dashboard polling.
 */
export async function getDeliveryStats(rawId) {
  const deliveryBoyId = toDeliveryBoyId(rawId);
  const cacheKey = buildKey("delivery", "stats", String(deliveryBoyId));
  return getOrSet(
    cacheKey,
    () => computeDeliveryStats(deliveryBoyId),
    getTTL("deliveryStats"),
  );
}

async function computeDeliveryStats(deliveryBoyId) {
  const [totalDeliveries, pendingOrders, cancelledOrders] = await Promise.all([
    Order.countDocuments({
      $or: [
        { deliveryBoy: deliveryBoyId, status: "delivered" },
        { returnDeliveryBoy: deliveryBoyId, returnStatus: { $in: ["returned", "refund_completed"] } },
      ],
    }),
    Order.countDocuments({
      $or: [
        { deliveryBoy: deliveryBoyId, status: { $nin: ["delivered", "cancelled"] } },
        { returnDeliveryBoy: deliveryBoyId, returnStatus: { $in: ["return_assigned", "return_in_transit", "return_drop_pending"] } },
      ],
    }),
    Order.countDocuments({
      deliveryBoy: deliveryBoyId,
      status: "cancelled",
    }),
  ]);

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const allTransactions = await Transaction.find({
    user: deliveryBoyId,
    userModel: "Delivery",
    $or: [
      { createdAt: { $gte: startOfToday } },
      { updatedAt: { $gte: startOfToday } },
    ],
  })
    .populate("order", "pricing paymentBreakdown")
    .lean();

  const todayEarnings = allTransactions
    .filter(
      (t) =>
        t.status === "Settled" &&
        (t.type === "Delivery Earning" ||
          t.type === "Incentive" ||
          t.type === "Bonus"),
    )
    .reduce((acc, t) => acc + t.amount, 0);

  const incentives = allTransactions
    .filter(
      (t) =>
        t.status === "Settled" &&
        (t.type === "Incentive" || t.type === "Bonus"),
    )
    .reduce((acc, t) => acc + t.amount, 0);

  const tipsReceived = allTransactions
    .filter((t) => t.type === "Delivery Earning" && t.status === "Settled")
    .reduce(
      (acc, t) =>
        acc +
        Number(
          t?.meta?.tipAmount ??
            t?.order?.paymentBreakdown?.riderTipAmount ??
            t?.order?.pricing?.tip ??
            0,
        ),
      0,
    );

  const wallet = await Wallet.findOne({
    ownerType: "DELIVERY_PARTNER",
    ownerId: deliveryBoyId,
  })
    .select("cashInHand")
    .lean();
  const cashCollected = roundCurrency(wallet?.cashInHand || 0);

  // Simple incentive tier mock logic for UI
  const targetOrders = 10;
  const remainingOrders = targetOrders - (totalDeliveries % targetOrders);
  const incentiveAmount = 300;

  // Fetch rider-specific data and global fallback settings
  const [deliveryDoc, globalSetting] = await Promise.all([
    Delivery.findById(deliveryBoyId)
      .select("onboardingPayment commissionType commissionValue dailySubscriptionFee")
      .lean(),
    Setting.findOne().select("riderRegistrationFee riderDailySubscriptionFee riderBaseEarning").lean(),
  ]);

  const onboardingAmount = deliveryDoc?.onboardingPayment?.amount != null && deliveryDoc?.onboardingPayment?.amount > 0
    ? deliveryDoc.onboardingPayment.amount
    : (globalSetting?.riderRegistrationFee ?? 500);

  const onboardingStatus = deliveryDoc?.onboardingPayment?.status || "pending";

  const riderCommissionStr = deliveryDoc?.commissionValue != null
    ? (deliveryDoc.commissionType === "percentage" ? `${deliveryDoc.commissionValue}%` : `₹${deliveryDoc.commissionValue}`)
    : (globalSetting?.riderBaseEarning != null ? `₹${globalSetting.riderBaseEarning}/order` : "Standard");

  const riderDailySub = deliveryDoc?.dailySubscriptionFee != null
    ? `₹${deliveryDoc.dailySubscriptionFee}`
    : (globalSetting?.riderDailySubscriptionFee != null ? `₹${globalSetting.riderDailySubscriptionFee}` : "₹0");

  return {
    today: todayEarnings,
    deliveries: totalDeliveries,
    pendingDeliveries: pendingOrders,
    cancelledDeliveries: cancelledOrders,
    incentiveData: {
      remainingOrders: remainingOrders === 0 ? targetOrders : remainingOrders,
      amount: incentiveAmount,
      tipsReceived: tipsReceived
    },
    incentives,
    cashCollected,
    onboardingFee: `₹${onboardingAmount}`,
    onboardingPaymentStatus: onboardingStatus,
    commissionRate: riderCommissionStr,
    dailySubscriptionFee: riderDailySub,
  };
}

/**
 * Earnings page payload: totals, 7-day chart, latest 20 transactions.
 * Cached for ~30s (`deliveryEarnings` TTL) to absorb dashboard polling.
 */
export async function getDeliveryEarnings(rawId, timeframe = "weekly", targetDateStr = null) {
  const deliveryBoyId = toDeliveryBoyId(rawId);
  const dateKey = targetDateStr ? targetDateStr.split('T')[0] : "now";
  const cacheKey = buildKey("delivery", "earnings", String(deliveryBoyId), timeframe, dateKey);
  return getOrSet(
    cacheKey,
    () => computeDeliveryEarnings(deliveryBoyId, timeframe, targetDateStr),
    getTTL("deliveryEarnings"),
  );
}

async function computeDeliveryEarnings(deliveryBoyId, timeframe = "weekly", targetDateStr = null) {
  const targetDate = targetDateStr ? new Date(targetDateStr) : new Date();
  
  let startBound = new Date(targetDate);
  let endBound = new Date(targetDate);
  
  if (timeframe === "daily") {
    startBound.setHours(0, 0, 0, 0);
    endBound.setHours(23, 59, 59, 999);
  } else if (timeframe === "monthly") {
    startBound = new Date(targetDate.getFullYear(), targetDate.getMonth(), 1);
    endBound = new Date(targetDate.getFullYear(), targetDate.getMonth() + 1, 0, 23, 59, 59, 999);
  } else {
    const day = targetDate.getDay(); 
    const diffToMonday = targetDate.getDate() - day + (day === 0 ? -6 : 1);
    startBound = new Date(targetDate.setDate(diffToMonday));
    startBound.setHours(0, 0, 0, 0);
    endBound = new Date(startBound);
    endBound.setDate(startBound.getDate() + 6);
    endBound.setHours(23, 59, 59, 999);
  }

  const transactions = await Transaction.find({
    user: deliveryBoyId,
    userModel: "Delivery",
    $or: [
      { createdAt: { $gte: startBound, $lte: endBound } },
      { updatedAt: { $gte: startBound, $lte: endBound } },
      { date: { $gte: startBound, $lte: endBound } },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(200)
    .populate("order", "orderId pricing paymentBreakdown");

  const wallet = await Wallet.findOne({
    ownerType: "DELIVERY_PARTNER",
    ownerId: deliveryBoyId,
  })
    .select("cashInHand")
    .lean();

  const totalEarnings = transactions
    .filter(
      (t) =>
        t.status === "Settled" &&
        (t.type === "Delivery Earning" ||
          t.type === "Incentive" ||
          t.type === "Bonus"),
    )
    .reduce((acc, t) => acc + t.amount, 0);

  const tipsReceived = transactions
    .filter((t) => t.type === "Delivery Earning" && t.status === "Settled")
    .reduce(
      (acc, t) =>
        acc +
        Number(
          t?.meta?.tipAmount ??
            t?.order?.paymentBreakdown?.riderTipAmount ??
            t?.order?.pricing?.tip ??
            0,
        ),
      0,
    );

  const onlinePay = transactions
    .filter((t) => t.type === "Delivery Earning" && t.status === "Settled")
    .reduce((acc, t) => acc + t.amount, 0);

  const incentives = transactions
    .filter(
      (t) =>
        (t.type === "Incentive" || t.type === "Bonus") && t.status === "Settled",
    )
    .reduce((acc, t) => acc + t.amount, 0);

  const cashCollected = roundCurrency(wallet?.cashInHand || 0);

  const chartData = [];
  
  if (timeframe === "daily") {
    const blocks = ["12AM", "4AM", "8AM", "12PM", "4PM", "8PM"];
    const blockTotals = [0, 0, 0, 0, 0, 0];
    const blockIncentives = [0, 0, 0, 0, 0, 0];
    
    transactions.forEach(t => {
      if (t.status === "Settled" && ["Delivery Earning", "Incentive", "Bonus"].includes(t.type)) {
        const hour = new Date(t.createdAt).getHours();
        const blockIndex = Math.floor(hour / 4);
        blockTotals[blockIndex] += t.amount;
        if (t.type === "Incentive" || t.type === "Bonus") {
          blockIncentives[blockIndex] += t.amount;
        }
      }
    });
    
    for (let i = 0; i < 6; i++) {
      chartData.push({
        name: blocks[i],
        earnings: blockTotals[i] - blockIncentives[i],
        incentives: blockIncentives[i]
      });
    }
  } else if (timeframe === "monthly") {
    const weekTotals = [0, 0, 0, 0, 0];
    const weekIncentives = [0, 0, 0, 0, 0];
    
    transactions.forEach(t => {
      if (t.status === "Settled" && ["Delivery Earning", "Incentive", "Bonus"].includes(t.type)) {
        const date = new Date(t.createdAt).getDate();
        const weekIndex = Math.min(Math.floor((date - 1) / 7), 4);
        weekTotals[weekIndex] += t.amount;
        if (t.type === "Incentive" || t.type === "Bonus") {
          weekIncentives[weekIndex] += t.amount;
        }
      }
    });
    
    for (let i = 0; i < 5; i++) {
      chartData.push({
        name: `W${i+1}`,
        earnings: weekTotals[i] - weekIncentives[i],
        incentives: weekIncentives[i]
      });
    }
  } else {
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const dayTotals = [0, 0, 0, 0, 0, 0, 0];
    const dayIncentives = [0, 0, 0, 0, 0, 0, 0];
    
    transactions.forEach(t => {
      if (t.status === "Settled" && ["Delivery Earning", "Incentive", "Bonus"].includes(t.type)) {
        let dayIndex = new Date(t.createdAt).getDay() - 1;
        if (dayIndex === -1) dayIndex = 6;
        dayTotals[dayIndex] += t.amount;
        if (t.type === "Incentive" || t.type === "Bonus") {
          dayIncentives[dayIndex] += t.amount;
        }
      }
    });
    
    for (let i = 0; i < 7; i++) {
      chartData.push({
        name: days[i],
        earnings: dayTotals[i] - dayIncentives[i],
        incentives: dayIncentives[i]
      });
    }
  }

  // Withdrawable wallet balance (all time): same formula as the withdrawal request
  // (settled transactions incl. bank deposits − pending/processing withdrawals).
  const [walletRow] = await Transaction.aggregate([
    // COD cash held for admin is not wallet money.
    { $match: { user: deliveryBoyId, userModel: "Delivery", type: { $nin: ["Cash Collection", "Cash Settlement"] } } },
    {
      $group: {
        _id: null,
        settled: { $sum: { $cond: [{ $eq: ["$status", "Settled"] }, "$amount", 0] } },
        reserved: {
          $sum: {
            $cond: [
              { $and: [{ $eq: ["$type", "Withdrawal"] }, { $in: ["$status", ["Pending", "Processing"]] }] },
              { $abs: "$amount" },
              0,
            ],
          },
        },
      },
    },
  ]);
  const walletBalance = roundCurrency((walletRow?.settled || 0) - (walletRow?.reserved || 0));

  return {
    totalEarnings,
    onlinePay,
    incentives,
    tipsReceived,
    cashCollected,
    chartData,
    transactions: transactions.slice(0, 20),
    walletBalance,
  };
}

/**
 * COD cash summary: system float, cash in hand, per-order toRemit/toCollect.
 * Cached for ~30s (`deliveryCodSummary` TTL).
 */
export async function getDeliveryCodCashSummary(rawId) {
  const deliveryBoyId = toDeliveryBoyId(rawId);
  const cacheKey = buildKey("delivery", "codSummary", String(deliveryBoyId));
  return getOrSet(
    cacheKey,
    () => computeDeliveryCodCashSummary(deliveryBoyId),
    getTTL("deliveryCodSummary"),
  );
}

async function computeDeliveryCodCashSummary(deliveryBoyId) {
  const wallet = await Wallet.findOne({
    ownerType: "DELIVERY_PARTNER",
    ownerId: deliveryBoyId,
  })
    .select("cashInHand")
    .lean();

  const orders = await Order.find({
    deliveryBoy: deliveryBoyId,
    paymentMode: "COD",
    status: { $ne: "cancelled" },
    orderStatus: { $ne: "cancelled" },
  })
    .select(
      "orderId status orderStatus deliveredAt createdAt financeFlags paymentBreakdown pricing",
    )
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();

  const normalized = orders.map((order) => {
    const codMarkedCollected = Boolean(
      order.financeFlags?.codMarkedCollected,
    );
    const gross = roundCurrency(
      order.paymentBreakdown?.grandTotal ?? order.pricing?.total ?? 0,
    );
    const riderCommission = roundCurrency(
      order.paymentBreakdown?.riderPayoutTotal ?? 0,
    );

    const estimatedNet = roundCurrency(Math.max(gross - riderCommission, 0));
    const pendingNet = roundCurrency(
      order.paymentBreakdown?.codPendingAmount ?? 0,
    );
    const contribution = codMarkedCollected ? pendingNet : estimatedNet;

    return {
      orderId: order.orderId,
      status: order.status,
      orderStatus: order.orderStatus,
      deliveredAt: order.deliveredAt || null,
      createdAt: order.createdAt || null,
      codMarkedCollected,
      amountGross: gross,
      riderCommission,
      amountNetExpected: estimatedNet,
      amountNetPending: pendingNet,
      systemFloatContribution: contribution,
    };
  });

  const systemFloatCOD = roundCurrency(
    normalized.reduce(
      (sum, row) => sum + Number(row.systemFloatContribution || 0),
      0,
    ),
  );

  const toRemit = normalized
    .filter(
      (row) => row.codMarkedCollected && Number(row.amountNetPending || 0) > 0,
    )
    .slice(0, 50);

  const toCollect = normalized
    .filter(
      (row) =>
        !row.codMarkedCollected && Number(row.amountNetExpected || 0) > 0,
    )
    .slice(0, 50);

  return {
    systemFloatCOD,
    cashInHand: roundCurrency(wallet?.cashInHand || 0),
    toRemit,
    toCollect,
  };
}

/* ---------------- Rider wallet charges (from the rider wallet, no Razorpay) ---------------- */

// IST calendar day, e.g. "2026-12-11".
const istDay = (d = new Date()) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);

/** Rider wallet balance: settled transactions − pending/processing withdrawals. */
export async function getRiderWalletBalance(rawId) {
  const riderId = toDeliveryBoyId(rawId);
  const [row] = await Transaction.aggregate([
    // COD cash held for admin is not wallet money.
    { $match: { user: riderId, userModel: "Delivery", type: { $nin: ["Cash Collection", "Cash Settlement"] } } },
    {
      $group: {
        _id: null,
        settled: { $sum: { $cond: [{ $eq: ["$status", "Settled"] }, "$amount", 0] } },
        reserved: {
          $sum: {
            $cond: [
              { $and: [{ $eq: ["$type", "Withdrawal"] }, { $in: ["$status", ["Pending", "Processing"]] }] },
              { $abs: "$amount" },
              0,
            ],
          },
        },
      },
    },
  ]);
  return roundCurrency((row?.settled || 0) - (row?.reserved || 0));
}

async function refreshRiderCache(riderId) {
  try {
    const { invalidate } = await import("../cacheService.js");
    await Promise.all([
      invalidate(buildKey("delivery", "earnings", String(riderId))),
      invalidate(buildKey("delivery", "stats", String(riderId))),
    ]);
  } catch {
    // Cache refresh is best-effort.
  }
}

/**
 * Onboarding fee of a new rider (status "due") is deducted from the rider wallet once
 * the balance covers it. One charge per rider (unique reference). Old riders are never charged.
 */
export async function chargeRiderOnboardingFeeFromWallet(rawId) {
  const riderId = toDeliveryBoyId(rawId);
  const rider = await Delivery.findById(riderId).select("onboardingPayment").lean();
  const amount = roundCurrency(rider?.onboardingPayment?.amount || 0);
  if (!rider || rider.onboardingPayment?.status !== "due") return { due: false, amount };
  if (amount <= 0) {
    await Delivery.updateOne({ _id: riderId, "onboardingPayment.status": "due" }, { $set: { "onboardingPayment.status": "exempt" } });
    return { due: false, amount: 0 };
  }
  const balance = await getRiderWalletBalance(riderId);
  if (balance < amount) return { due: true, amount, balance };
  try {
    await Transaction.create({
      user: riderId,
      userModel: "Delivery",
      type: "Rider Onboarding Fee",
      amount: -amount,
      status: "Settled",
      reference: `DLV-ONB-${riderId}`,
      meta: { source: "wallet", fee: amount },
    });
  } catch (error) {
    if (error?.code !== 11000) throw error; // already deducted
  }
  await Delivery.updateOne(
    { _id: riderId, "onboardingPayment.status": "due" },
    { $set: { "onboardingPayment.status": "completed", "onboardingPayment.paidAt": new Date() } },
  );
  await refreshRiderCache(riderId);
  return { due: false, amount, charged: true };
}

/**
 * Rider platform fee (Daily Plan): deducted from the rider wallet once per day, on the
 * rider's first delivered order of the day (same rule as the seller daily fee).
 * Rider's own fee wins over Setting.riderDailySubscriptionFee. A seller's own delivery
 * boys are not platform riders and pay nothing. Returns the created row or null.
 */
export async function chargeRiderPlatformFee(rawId, { orderMongoId = null, orderId = null } = {}) {
  const riderId = toDeliveryBoyId(rawId);
  const [rider, setting] = await Promise.all([
    Delivery.findById(riderId).select("dailySubscriptionFee sellerId").lean(),
    Setting.findOne().select("riderDailySubscriptionFee").lean(),
  ]);
  if (!rider || rider.sellerId) return null;
  const fee = roundCurrency(rider.dailySubscriptionFee != null ? rider.dailySubscriptionFee : (setting?.riderDailySubscriptionFee || 0));
  if (!(fee > 0)) return null;
  const day = istDay();
  try {
    const row = await Transaction.create({
      user: riderId,
      userModel: "Delivery",
      ...(orderMongoId ? { order: orderMongoId } : {}),
      type: "Rider Platform Fee",
      amount: -fee,
      status: "Settled",
      reference: `DLV-FEE-${riderId}-${day}`,
      meta: { source: "wallet", fee, day, orderId },
    });
    await refreshRiderCache(riderId);
    return row;
  } catch (error) {
    if (error?.code === 11000) return null; // already deducted today
    throw error;
  }
}

export default {
  getDeliveryStats,
  getDeliveryEarnings,
  getDeliveryCodCashSummary,
};
