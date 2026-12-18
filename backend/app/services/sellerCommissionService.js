import crypto from "crypto";
import mongoose from "mongoose";
import Seller from "../models/seller.js";
import Setting from "../models/setting.js";
import Transaction from "../models/transaction.js";

/**
 * Seller commission wallet (client flow):
 *  - Every delivered order (cash / online / wallet) → seller pays the admin
 *    commission (order.paymentBreakdown.adminProductCommissionTotal). It is
 *    deducted from the seller wallet as a "Seller Commission" transaction.
 *  - Seller stays active while the wallet balance covers commission. When the
 *    balance drops to/below Setting.sellerMinWalletBalance → auto-suspended.
 *  - Seller subscription is deducted only on a day with an order: on the first
 *    delivered order of the day. A day without orders costs nothing.
 *  - Seller adds money (bank transfer deposit, verified by admin) → re-activated automatically.
 *  - Onboarding fee of a new shop is deducted from the wallet once it has the money.
 *  - Balance above the minimum can be withdrawn.
 *
 * Wallet balance = settled seller transactions − pending/processing withdrawals
 * (same formula the withdrawal request already uses).
 */

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const httpError = (status, message) => Object.assign(new Error(message), { statusCode: status });

export const WALLET_SUSPEND_REASON = "Wallet balance exhausted. Please recharge your wallet to activate your shop again.";

async function getWalletSettings() {
  const s = (await Setting.findOne()
    .select("sellerMinWalletBalance sellerMinWalletRecharge sellerSubscriptionFee sellerSubscriptionValidityDays")
    .lean()) || {};
  return {
    minBalance: Math.max(0, Number(s.sellerMinWalletBalance ?? 0)),
    minRecharge: Math.max(1, Number(s.sellerMinWalletRecharge ?? 100)),
    subscriptionFee: Math.max(0, Number(s.sellerSubscriptionFee ?? 0)),
    subscriptionDays: Math.max(1, Number(s.sellerSubscriptionValidityDays ?? 30)),
  };
}

export async function getSellerWalletBalance(sellerId) {
  const sellerOid = new mongoose.Types.ObjectId(String(sellerId));
  const [row] = await Transaction.aggregate([
    { $match: { user: sellerOid, userModel: "Seller" } },
    {
      $group: {
        _id: null,
        settled: { $sum: { $cond: [{ $eq: ["$status", "Settled"] }, "$amount", 0] } },
        pendingWithdrawals: {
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
  return round2((row?.settled || 0) - (row?.pendingWithdrawals || 0));
}

const isSubscriptionActive = (seller) =>
  !!(seller?.subscription?.expiresAt && new Date(seller.subscription.expiresAt) > new Date());

// India calendar day: subscriptions run until 12:00 at night (IST), not 24 hours from the payment.
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const istDay = (d = new Date()) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
const istDayStart = (d) => new Date(new Date(`${istDay(d)}T00:00:00.000Z`).getTime() - IST_OFFSET_MS);

/**
 * Pay the seller subscription (Setting.sellerSubscriptionFee) from the wallet.
 * One charge per period: the reference is tied to the previous expiry, so two
 * parallel calls can never deduct twice. Returns true when a charge was made.
 */
async function chargeSubscriptionFromWallet(seller, { subscriptionFee, subscriptionDays }) {
  const prev = seller.subscription?.expiresAt ? new Date(seller.subscription.expiresAt) : null;
  const now = new Date();
  // Early renewal extends from the current expiry; otherwise from now.
  const base = prev && prev > now ? prev : now;
  const expiresAt = new Date(istDayStart(base).getTime() + subscriptionDays * DAY_MS);
  const reference = `SLR-SUBS-${seller._id}-${prev ? prev.getTime() : "first"}`;

  try {
    await Transaction.create({
      user: seller._id,
      userModel: "Seller",
      type: "Seller Subscription",
      amount: -Math.abs(subscriptionFee),
      status: "Settled",
      reference,
      meta: { source: "wallet", fee: subscriptionFee, validityDays: subscriptionDays, from: base, to: expiresAt },
    });
  } catch (error) {
    if (error?.code === 11000) return false; // already charged for this period
    throw error;
  }

  await Seller.updateOne(
    { _id: seller._id },
    {
      $set: {
        subscription: {
          status: "active",
          amount: subscriptionFee,
          paidAt: now,
          expiresAt,
        },
      },
    },
  );
  return true;
}

/**
 * Called for a delivered order: deduct the subscription when the current period is over
 * (validity 1 day = once per day, on the first order). Runs for approved and wallet-suspended shops.
 */
export async function chargeSellerSubscriptionForOrder(sellerId) {
  const settings = await getWalletSettings();
  if (settings.subscriptionFee <= 0) return false;
  const seller = await Seller.findById(sellerId).select("subscription").lean();
  if (!seller || isSubscriptionActive(seller)) return false;
  const charged = await chargeSubscriptionFromWallet(seller, settings);
  if (charged) await enforceSellerWalletStatus(sellerId); // suspend if the wallet is now empty
  return charged;
}

/**
 * Onboarding fee of a new shop (status "due") is deducted from the seller wallet once
 * the balance covers it. One charge per shop (unique reference). Old shops are never charged.
 */
export async function chargeSellerOnboardingFeeFromWallet(sellerId) {
  const seller = await Seller.findById(sellerId).select("onboardingPayment").lean();
  const amount = round2(seller?.onboardingPayment?.amount || 0);
  if (!seller || seller.onboardingPayment?.status !== "due") return { due: false, amount };
  if (amount <= 0) {
    await Seller.updateOne({ _id: seller._id, "onboardingPayment.status": "due" }, { $set: { "onboardingPayment.status": "exempt" } });
    return { due: false, amount: 0 };
  }
  const balance = await getSellerWalletBalance(sellerId);
  if (balance < amount) return { due: true, amount, balance };
  try {
    await Transaction.create({
      user: seller._id,
      userModel: "Seller",
      type: "Seller Onboarding Fee",
      amount: -amount,
      status: "Settled",
      reference: `SLR-ONB-${seller._id}`,
      meta: { source: "wallet", fee: amount },
    });
  } catch (error) {
    if (error?.code !== 11000) throw error; // already deducted
  }
  await Seller.updateOne(
    { _id: seller._id, "onboardingPayment.status": "due" },
    { $set: { "onboardingPayment.status": "completed", "onboardingPayment.paidAt": new Date() } },
  );
  return { due: false, amount, charged: true };
}

/**
 * Wallet rules (client flow):
 *  1. Balance <= Setting.sellerMinWalletBalance -> suspended.
 *  2. After recharge (balance above minimum) -> re-activated.
 * The subscription is not charged here: only on an order day (chargeSellerSubscriptionForOrder).
 * Admin (manual) suspensions and pending/rejected sellers are never touched.
 */
export async function enforceSellerWalletStatus(sellerId) {
  // New shop: onboarding fee from the wallet first (when the money is there).
  try {
    await chargeSellerOnboardingFeeFromWallet(sellerId);
  } catch (e) {
    console.error("Seller onboarding fee from wallet failed:", e.message);
  }
  const [settings, seller] = await Promise.all([
    getWalletSettings(),
    Seller.findById(sellerId).select("applicationStatus isActive isVerified walletSuspended rejectionReason").lean(),
  ]);
  const { minBalance } = settings;
  const balance = await getSellerWalletBalance(sellerId);
  if (!seller) return { balance, minBalance, changed: null };

  const managed =
    seller.applicationStatus === "approved" ||
    (seller.applicationStatus === "suspended" && seller.walletSuspended === true);
  if (!managed) return { balance, minBalance, changed: null };

  const reason = WALLET_SUSPEND_REASON;
  const mustSuspend = balance <= minBalance;

  // 1. Suspend
  if (mustSuspend && seller.applicationStatus === "approved" && !seller.walletSuspended) {
    await Seller.updateOne(
      { _id: sellerId, applicationStatus: "approved" },
      {
        $set: {
          applicationStatus: "suspended",
          statusBeforeSuspension: "approved",
          isActive: false,
          walletSuspended: true,
          rejectionReason: reason,
          reviewedAt: new Date(),
        },
      },
    );
    return { balance, minBalance, changed: "suspended" };
  }

  // Already wallet-suspended: keep the reason shown to the seller correct.
  if (mustSuspend && seller.walletSuspended && seller.rejectionReason !== reason) {
    await Seller.updateOne({ _id: sellerId, walletSuspended: true }, { $set: { rejectionReason: reason } });
  }

  // 2. Re-activate
  if (!mustSuspend && seller.walletSuspended && seller.applicationStatus === "suspended") {
    await Seller.updateOne(
      { _id: sellerId, walletSuspended: true, applicationStatus: "suspended" },
      {
        $set: {
          applicationStatus: "approved",
          isActive: true,
          isVerified: true,
          walletSuspended: false,
          statusBeforeSuspension: null,
          reviewedAt: new Date(),
        },
        $unset: { rejectionReason: 1 },
      },
    );
    return { balance, minBalance, changed: "activated" };
  }

  return { balance, minBalance, changed: null };
}

/** Seller taps "Pay from Wallet" (first payment or early renewal). */
export async function paySellerSubscriptionFromWallet(sellerId) {
  const settings = await getWalletSettings();
  if (settings.subscriptionFee <= 0) return { exempt: true };
  const seller = await Seller.findById(sellerId).select("applicationStatus walletSuspended subscription").lean();
  if (!seller) throw httpError(404, "Seller not found");
  const balance = await getSellerWalletBalance(sellerId);
  if (balance < settings.subscriptionFee) {
    throw httpError(400, `Not enough wallet balance (₹${balance}). Please recharge your wallet to pay the ₹${settings.subscriptionFee} subscription.`);
  }
  const charged = await chargeSubscriptionFromWallet(seller, settings);
  if (!charged) throw httpError(409, "Subscription payment is already being processed. Please refresh.");
  const status = await enforceSellerWalletStatus(sellerId);
  return { charged: true, ...status };
}

function resolvePaymentLabel(order) {
  const pb = order?.paymentBreakdown || {};
  const grand = Number(pb.grandTotal || order?.pricing?.total || 0);
  const wallet = Number(pb.walletAmount || 0);
  if (wallet > 0 && wallet >= grand) return "WALLET";
  const method = String(order?.payment?.method || "").toLowerCase();
  if (order?.paymentMode === "DIRECT" || method === "direct") return "DIRECT (UPI/BANK)";
  if (order?.paymentMode === "COD" || method === "cash" || method === "cod") return "CASH";
  return "ONLINE";
}

/**
 * Deduct the admin commission of a delivered order from the seller wallet.
 * Idempotent (one row per order via unique reference). Never throws.
 */
export async function recordOrderSellerCommission(order) {
  try {
    if (!order?.seller) return null;
    const commission = round2(order.paymentBreakdown?.adminProductCommissionTotal || 0);
    if (commission <= 0) return null;

    const orderCode = order.orderId || String(order._id);
    const reference = `SLR-COM-${orderCode}`;
    const sellerSettings = order.pricingSnapshot?.sellerCommissionSettings || {};

    await Transaction.findOneAndUpdate(
      { reference },
      {
        $setOnInsert: {
          user: order.seller,
          userModel: "Seller",
          order: order._id,
          type: "Seller Commission",
          amount: -commission,
          status: "Settled",
          reference,
          meta: {
            source: "order",
            orderId: orderCode,
            paymentMode: resolvePaymentLabel(order),
            saleAmount: round2(order.paymentBreakdown?.productSubtotal || 0),
            orderTotal: round2(order.paymentBreakdown?.grandTotal || order.pricing?.total || 0),
            commission,
            commissionType: sellerSettings.sellerCommissionType || null,
            commissionValue: sellerSettings.sellerCommissionValue ?? null,
          },
        },
      },
      { upsert: true, new: true },
    );

    await enforceSellerWalletStatus(order.seller);
    return commission;
  } catch (error) {
    console.error("Error recording seller commission:", error);
    return null;
  }
}

/* ---------------- Seller: summary ---------------- */
// Rows shown in the seller wallet table: commission / recharge / subscriptions, bank deposits,
// and the wallet part of 'Pay to Seller' orders (held until delivery OTP, then credited).
const WALLET_TABLE_FILTER = [
  { type: { $in: ["Seller Commission", "Wallet Recharge", "Seller Subscription", "Seller Daily Subscription", "Wallet Deposit", "Seller Onboarding Fee"] } },
  { type: "Order Payment", "meta.walletHold": true },
];

export async function getSellerCommissionSummary(sellerId, { page = 1, limit = 20 } = {}) {
  try { await enforceSellerWalletStatus(sellerId); } catch (e) { console.error("wallet rules failed:", e.message); }
  const sellerOid = new mongoose.Types.ObjectId(String(sellerId));
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);

  const [settings, balance, seller, totals, todayAgg, rechargeAgg, items, count, feeAgg] = await Promise.all([
    getWalletSettings(),
    getSellerWalletBalance(sellerId),
    Seller.findById(sellerId).select("applicationStatus walletSuspended rejectionReason").lean(),
    Transaction.aggregate([
      { $match: { user: sellerOid, userModel: "Seller", type: "Seller Commission", status: "Settled" } },
      { $group: { _id: null, total: { $sum: { $abs: "$amount" } }, count: { $sum: 1 } } },
    ]),
    Transaction.aggregate([
      { $match: { user: sellerOid, userModel: "Seller", type: "Seller Commission", status: "Settled", createdAt: { $gte: startOfDay } } },
      { $group: { _id: null, total: { $sum: { $abs: "$amount" } } } },
    ]),
    Transaction.aggregate([
      { $match: { user: sellerOid, userModel: "Seller", type: "Wallet Recharge", status: "Settled" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    Transaction.find({ user: sellerOid, userModel: "Seller", $or: WALLET_TABLE_FILTER })
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    Transaction.countDocuments({ user: sellerOid, userModel: "Seller", $or: WALLET_TABLE_FILTER }),
    // Display totals: onboarding fee + subscriptions paid from the wallet (read only).
    Transaction.aggregate([
      { $match: { user: sellerOid, userModel: "Seller", type: { $in: ["Seller Onboarding Fee", "Seller Subscription", "Seller Daily Subscription"] }, status: "Settled" } },
      { $group: { _id: "$type", total: { $sum: { $abs: "$amount" } } } },
    ]),
  ]);
  const feeTotal = (...types) => round2(feeAgg.filter((r) => types.includes(r._id)).reduce((s, r) => s + (r.total || 0), 0));

  return {
    walletBalance: balance,
    minBalance: settings.minBalance,
    minRecharge: settings.minRecharge,
    withdrawable: round2(Math.max(0, balance - settings.minBalance)),
    walletSuspended: !!seller?.walletSuspended,
    suspendReason: seller?.walletSuspended ? seller?.rejectionReason || null : null,
    applicationStatus: seller?.applicationStatus || null,
    totalOnboardingFee: feeTotal("Seller Onboarding Fee"),
    totalSubscription: feeTotal("Seller Subscription", "Seller Daily Subscription"),
    totalCommission: round2(totals[0]?.total || 0),
    commissionCount: totals[0]?.count || 0,
    todayCommission: round2(todayAgg[0]?.total || 0),
    totalRecharged: round2(rechargeAgg[0]?.total || 0),
    items: items.map((t) => ({
      id: String(t._id),
      type: t.type,
      reference: t.reference,
      amount: round2(t.amount),
      status: t.status,
      orderId: t.meta?.orderId || (String(t.reference || "").startsWith("SLR-WLT-") ? String(t.reference).slice(8) : null),
      paymentMode: t.meta?.paymentMode || null,
      saleAmount: t.meta?.saleAmount ?? null,
      commissionType: t.meta?.commissionType || null,
      commissionValue: t.meta?.commissionValue ?? null,
      createdAt: t.createdAt,
    })),
    page: safePage,
    limit: safeLimit,
    total: count,
  };
}

/* ---------------- Admin: report ---------------- */
export async function getAdminSellerCommissionReport({ sellerId = null, from = null, to = null, page = 1, limit = 25 } = {}) {
  const match = { userModel: "Seller", type: "Seller Commission", status: "Settled" };
  if (sellerId && mongoose.Types.ObjectId.isValid(String(sellerId))) match.user = new mongoose.Types.ObjectId(String(sellerId));
  if (from || to) {
    match.createdAt = {};
    if (from) match.createdAt.$gte = new Date(from);
    if (to) {
      const end = new Date(to);
      if (String(to).length <= 10) end.setHours(23, 59, 59, 999); // date-only → end of that day
      match.createdAt.$lte = end;
    }
  }
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const safePage = Math.max(1, Number(page) || 1);
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const [totals, today, bySeller, items, count] = await Promise.all([
    Transaction.aggregate([
      { $match: match },
      { $group: { _id: null, total: { $sum: { $abs: "$amount" } }, count: { $sum: 1 } } },
    ]),
    Transaction.aggregate([
      { $match: { ...match, createdAt: { ...(match.createdAt || {}), $gte: startOfDay } } },
      { $group: { _id: null, total: { $sum: { $abs: "$amount" } } } },
    ]),
    Transaction.aggregate([
      { $match: match },
      { $group: { _id: "$user", total: { $sum: { $abs: "$amount" } }, count: { $sum: 1 }, last: { $max: "$createdAt" } } },
      { $sort: { total: -1 } },
      { $limit: 100 },
      { $lookup: { from: "sellers", localField: "_id", foreignField: "_id", as: "seller" } },
      { $unwind: { path: "$seller", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          total: 1,
          count: 1,
          last: 1,
          shopName: "$seller.shopName",
          ownerName: "$seller.name",
          phone: "$seller.phone",
          applicationStatus: "$seller.applicationStatus",
          walletSuspended: "$seller.walletSuspended",
        },
      },
    ]),
    Transaction.find(match)
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .populate("user", "shopName name phone")
      .lean(),
    Transaction.countDocuments(match),
  ]);

  const sellers = await Promise.all(
    bySeller.map(async (s) => ({
      sellerId: String(s._id),
      shopName: s.shopName || "-",
      ownerName: s.ownerName || "-",
      phone: s.phone || "",
      applicationStatus: s.applicationStatus || null,
      walletSuspended: !!s.walletSuspended,
      totalCommission: round2(s.total),
      orders: s.count,
      lastAt: s.last,
      walletBalance: await getSellerWalletBalance(s._id),
    })),
  );

  return {
    totalCommission: round2(totals[0]?.total || 0),
    commissionCount: totals[0]?.count || 0,
    todayCommission: round2(today[0]?.total || 0),
    sellers,
    items: items.map((t) => ({
      id: String(t._id),
      sellerId: t.user?._id ? String(t.user._id) : String(t.user || ""),
      shopName: t.user?.shopName || "-",
      ownerName: t.user?.name || "-",
      orderId: t.meta?.orderId || null,
      paymentMode: t.meta?.paymentMode || null,
      saleAmount: t.meta?.saleAmount ?? null,
      commissionType: t.meta?.commissionType || null,
      commissionValue: t.meta?.commissionValue ?? null,
      commission: round2(Math.abs(t.amount)),
      createdAt: t.createdAt,
    })),
    page: safePage,
    limit: safeLimit,
    total: count,
  };
}
