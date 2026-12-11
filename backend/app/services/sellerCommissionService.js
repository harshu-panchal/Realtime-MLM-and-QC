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
 *  - Seller recharges the wallet (Razorpay) → re-activated automatically.
 *  - Balance above the minimum can be withdrawn.
 *
 * Wallet balance = settled seller transactions − pending/processing withdrawals
 * (same formula the withdrawal request already uses).
 */

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const httpError = (status, message) => Object.assign(new Error(message), { statusCode: status });

export const WALLET_SUSPEND_REASON = "Wallet balance exhausted. Please recharge your wallet to activate your shop again.";
export const SUBSCRIPTION_SUSPEND_REASON = "Subscription due: not enough wallet balance to pay the seller subscription. Please recharge your wallet to activate your shop again.";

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
  const expiresAt = new Date(base.getTime() + subscriptionDays * 24 * 60 * 60 * 1000);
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
 * Wallet rules (client flow):
 *  1. Subscription due (fee > 0 and not active) -> paid from the wallet when the
 *     balance covers it; otherwise the seller is suspended.
 *  2. Balance <= Setting.sellerMinWalletBalance -> suspended.
 *  3. After recharge (subscription paid + balance above minimum) -> re-activated.
 * Admin (manual) suspensions and pending/rejected sellers are never touched.
 */
export async function enforceSellerWalletStatus(sellerId) {
  const [settings, seller] = await Promise.all([
    getWalletSettings(),
    Seller.findById(sellerId).select("applicationStatus isActive isVerified walletSuspended rejectionReason subscription").lean(),
  ]);
  const { minBalance, subscriptionFee } = settings;
  let balance = await getSellerWalletBalance(sellerId);
  if (!seller) return { balance, minBalance, changed: null };

  const managed =
    seller.applicationStatus === "approved" ||
    (seller.applicationStatus === "suspended" && seller.walletSuspended === true);
  if (!managed) return { balance, minBalance, changed: null };

  // 1. Subscription
  let subscriptionCharged = false;
  let subscriptionDue = false;
  if (subscriptionFee > 0 && !isSubscriptionActive(seller)) {
    if (balance >= subscriptionFee) {
      subscriptionCharged = await chargeSubscriptionFromWallet(seller, settings);
      balance = await getSellerWalletBalance(sellerId);
      if (!subscriptionCharged) {
        // A parallel call charged it; re-check from the DB.
        const fresh = await Seller.findById(sellerId).select("subscription").lean();
        subscriptionDue = !isSubscriptionActive(fresh);
      }
    } else {
      subscriptionDue = true;
    }
  }

  const reason = subscriptionDue ? SUBSCRIPTION_SUSPEND_REASON : WALLET_SUSPEND_REASON;
  const mustSuspend = subscriptionDue || balance <= minBalance;

  // 2. Suspend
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
    return { balance, minBalance, subscriptionCharged, subscriptionDue, changed: "suspended" };
  }

  // Already wallet-suspended: keep the reason shown to the seller correct.
  if (mustSuspend && seller.walletSuspended && seller.rejectionReason !== reason) {
    await Seller.updateOne({ _id: sellerId, walletSuspended: true }, { $set: { rejectionReason: reason } });
  }

  // 3. Re-activate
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
    return { balance, minBalance, subscriptionCharged, subscriptionDue, changed: "activated" };
  }

  return { balance, minBalance, subscriptionCharged, subscriptionDue, changed: null };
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
export async function getSellerCommissionSummary(sellerId, { page = 1, limit = 20 } = {}) {
  try { await enforceSellerWalletStatus(sellerId); } catch (e) { console.error("wallet rules failed:", e.message); }
  const sellerOid = new mongoose.Types.ObjectId(String(sellerId));
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const safePage = Math.max(1, Number(page) || 1);

  const [settings, balance, seller, totals, todayAgg, rechargeAgg, items, count] = await Promise.all([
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
    Transaction.find({ user: sellerOid, userModel: "Seller", type: { $in: ["Seller Commission", "Wallet Recharge", "Seller Subscription", "Seller Daily Subscription"] } })
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    Transaction.countDocuments({ user: sellerOid, userModel: "Seller", type: { $in: ["Seller Commission", "Wallet Recharge", "Seller Subscription", "Seller Daily Subscription"] } }),
  ]);

  return {
    walletBalance: balance,
    minBalance: settings.minBalance,
    minRecharge: settings.minRecharge,
    withdrawable: round2(Math.max(0, balance - settings.minBalance)),
    walletSuspended: !!seller?.walletSuspended,
    suspendReason: seller?.walletSuspended ? seller?.rejectionReason || null : null,
    applicationStatus: seller?.applicationStatus || null,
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
      orderId: t.meta?.orderId || null,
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

/* ---------------- Seller: wallet recharge (Razorpay) ---------------- */
export async function createWalletRechargeOrder(sellerId, amount) {
  const { minRecharge } = await getWalletSettings();
  const value = round2(amount);
  if (!Number.isFinite(value) || value < minRecharge) {
    throw httpError(400, `Minimum recharge amount is ₹${minRecharge}`);
  }
  if (value > 500000) throw httpError(400, "Maximum recharge amount is ₹5,00,000");

  const { RazorpayAdapter } = await import("./payment/providers/razorpay.adapter.js");
  const adapter = new RazorpayAdapter();
  // Seller id inside the receipt binds the Razorpay order to this seller (max 40 chars).
  const merchantOrderId = `SRCH_${String(sellerId)}_${Date.now().toString(36)}`;
  const result = await adapter.initiatePayment({
    merchantOrderId,
    amountPaise: Math.round(value * 100),
    redirectUrl: "",
  });

  return {
    razorpayOrderId: result.gatewayResponse?.razorpayOrderId,
    amount: value,
    currency: "INR",
    keyId: process.env.RAZORPAY_KEY_ID,
    merchantOrderId,
  };
}

export async function verifyWalletRecharge(sellerId, { razorpay_order_id, razorpay_payment_id, razorpay_signature } = {}) {
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    throw httpError(400, "Payment verification parameters missing");
  }
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) throw httpError(500, "Payment gateway secret not configured");

  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest("hex");
  if (expected !== razorpay_signature) throw httpError(400, "Invalid payment signature");

  const reference = `SLR-RCH-${razorpay_payment_id}`;
  const existing = await Transaction.findOne({ reference }).select("user").lean();
  if (existing) {
    if (String(existing.user) !== String(sellerId)) throw httpError(400, "This payment has already been used");
    const status = await enforceSellerWalletStatus(sellerId);
    return { alreadyCredited: true, ...status };
  }

  // Amount is taken from Razorpay (never from the client) and the order must
  // belong to this seller.
  const { RazorpayAdapter } = await import("./payment/providers/razorpay.adapter.js");
  const adapter = new RazorpayAdapter();
  const { gatewayResponse: rzpOrder } = await adapter.getPaymentStatus({
    payment: { rawGatewayResponse: { razorpayOrderId: razorpay_order_id } },
  });
  const receipt = String(rzpOrder?.notes?.merchantOrderId || rzpOrder?.receipt || "");
  if (!receipt.startsWith(`SRCH_${String(sellerId)}_`)) throw httpError(400, "This payment does not belong to your wallet recharge");
  const amount = round2(Number(rzpOrder?.amount || 0) / 100);
  if (amount <= 0) throw httpError(400, "Unable to verify the recharge amount");

  try {
    await Transaction.create({
      user: sellerId,
      userModel: "Seller",
      type: "Wallet Recharge",
      amount,
      status: "Settled",
      reference,
      meta: { razorpayOrderId: razorpay_order_id, razorpayPaymentId: razorpay_payment_id },
    });
  } catch (error) {
    if (error?.code !== 11000) throw error; // parallel verify of the same payment
  }

  const status = await enforceSellerWalletStatus(sellerId);
  return { amount, ...status };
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
