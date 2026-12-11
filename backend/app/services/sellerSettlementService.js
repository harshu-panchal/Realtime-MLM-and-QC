import mongoose from "mongoose";

import Seller from "../models/seller.js";
import Setting from "../models/setting.js";
import Transaction from "../models/transaction.js";
import { createLedgerEntry } from "./finance/ledgerService.js";
import { getOrCreateWallet } from "./finance/walletService.js";
import { LEDGER_DIRECTION, LEDGER_STATUS, LEDGER_TRANSACTION_TYPE, OWNER_TYPE } from "../constants/finance.js";
import {
  isRazorpayXConfigured,
  createContact,
  createBankFundAccount,
  createPayout,
  fetchPayout,
} from "./payment/providers/razorpayx.adapter.js";

/**
 * Automatic daily seller bank settlement.
 *
 * The seller wallet is the existing one (settled seller transactions minus
 * pending/processing withdrawals). A settlement is a "Withdrawal" transaction
 * with meta.settlement = true:
 *   create  → status "Processing"  (amount is reserved: it leaves the available balance)
 *   success → status "Settled"     only on provider confirmation (API "processed" / webhook) or admin bank UTR
 *   failure → status "Failed"      (the reserved amount is automatically available again)
 *
 * Reference `STL-<sellerId>-<YYYYMMDD IST>` is unique: one settlement per seller per day,
 * and the same value is the payout idempotency key, so a retry never pays twice.
 * The seller keeps Setting.sellerMinWalletBalance (needed for commission), like a manual withdrawal.
 */

const TZ = "Asia/Kolkata";
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const SUCCESS_STATUSES = new Set(["processed"]);
const FAILURE_STATUSES = new Set(["failed", "rejected", "reversed", "cancelled"]);

/** IST calendar parts for a date. */
export function istParts(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return {
    dateKey: `${parts.year}${parts.month}${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export async function getSettlementSettings() {
  const s = (await Setting.findOne()
    .select("sellerSettlementEnabled sellerSettlementTime sellerSettlementMinAmount sellerMinWalletBalance")
    .lean()) || {};
  const [hh, mm] = String(s.sellerSettlementTime || "10:00").split(":").map(Number);
  return {
    enabled: s.sellerSettlementEnabled === true,
    time: s.sellerSettlementTime || "10:00",
    timeMinutes: (Number.isFinite(hh) ? hh : 10) * 60 + (Number.isFinite(mm) ? mm : 0),
    minAmount: Math.max(1, Number(s.sellerSettlementMinAmount ?? 100)),
    keepBalance: Math.max(0, Number(s.sellerMinWalletBalance ?? 0)),
    providerConfigured: isRazorpayXConfigured(),
  };
}

const bankKey = (pd) => `${String(pd?.accountNumber || "").trim()}|${String(pd?.ifsc || "").trim().toUpperCase()}`;

/** KYC verified (approved by admin) and bank account verified by admin for the current account. */
export function isSellerEligible(seller) {
  const pd = seller?.paymentDetails || {};
  return !!(
    seller &&
    seller.isVerified === true &&
    seller.applicationStatus === "approved" &&
    /^\d{6,18}$/.test(String(pd.accountNumber || "")) &&
    /^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(pd.ifsc || "").toUpperCase()) &&
    pd.bankVerifiedAt &&
    pd.bankVerifiedAccount === bankKey(pd)
  );
}

async function sellerAvailableBalance(sellerId, session) {
  const [row] = await Transaction.aggregate([
    { $match: { user: new mongoose.Types.ObjectId(String(sellerId)), userModel: "Seller" } },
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
  ]).session(session || null);
  return round2((row?.settled || 0) - (row?.reserved || 0));
}

/**
 * Creates (reserves) today's settlement for one seller. Returns the transaction,
 * or null when nothing is due / already settled today.
 */
export async function createSettlementForSeller(seller, settings, { dateKey, trigger = "schedule" } = {}) {
  if (!isSellerEligible(seller)) return null;
  const reference = `STL-${seller._id}-${dateKey}`;
  const session = await mongoose.startSession();
  let created = null;
  try {
    await session.withTransaction(async () => {
      created = null;
      // Write to the seller row first: two transactions for the same seller then
      // conflict and the second one retries and sees the first one's reservation.
      await Seller.updateOne({ _id: seller._id }, { $set: { updatedAt: new Date() } }, { session });
      if (await Transaction.exists({ reference }).session(session)) return;

      const available = await sellerAvailableBalance(seller._id, session);
      const payable = round2(available - settings.keepBalance);
      if (payable < settings.minAmount) return;

      const amountPaise = Math.floor(payable * 100);
      const amount = amountPaise / 100;
      const pd = seller.paymentDetails || {};
      [created] = await Transaction.create(
        [{
          user: seller._id,
          userModel: "Seller",
          type: "Withdrawal",
          amount: -amount,
          status: "Processing",
          reference,
          meta: {
            settlement: true,
            settlementId: reference,
            amountPaise,
            trigger,
            transferType: "bank_transfer",
            provider: settings.providerConfigured ? "RAZORPAYX" : "MANUAL",
            payoutStatus: settings.providerConfigured ? "QUEUED" : "AWAITING_PROVIDER",
            payoutId: "",
            utr: "",
            failureReason: "",
            attempts: 0,
            bank: {
              accountHolderName: pd.accountHolderName || "",
              accountLast4: String(pd.accountNumber || "").slice(-4),
              ifsc: String(pd.ifsc || "").toUpperCase(),
            },
            history: [{ status: "CREATED", at: new Date(), note: `Reserved ₹${amount} for settlement` }],
          },
        }],
        { session },
      );

      const wallet = await getOrCreateWallet(OWNER_TYPE.SELLER, seller._id, { session });
      await createLedgerEntry(
        {
          walletId: wallet._id,
          actorType: OWNER_TYPE.SELLER,
          actorId: seller._id,
          type: LEDGER_TRANSACTION_TYPE.SELLER_SETTLEMENT,
          direction: LEDGER_DIRECTION.DEBIT,
          amount,
          status: LEDGER_STATUS.PENDING,
          reference,
          correlationId: reference,
          description: "Seller wallet reserved for bank settlement",
          idempotencyKey: `${reference}-RESERVE`,
          metadata: { amountPaise },
        },
        { session },
      );
    });
  } catch (error) {
    if (error?.code === 11000) return null; // created by a parallel run
    throw error;
  } finally {
    session.endSession();
  }
  return created;
}

async function pushHistory(txnId, entry) {
  await Transaction.updateOne(
    { _id: txnId },
    { $push: { "meta.history": { ...entry, at: new Date() } } },
  );
}

/**
 * Applies a provider / admin status to a settlement. Idempotent: a terminal
 * settlement is never changed again (except processed → reversed, when the bank returns the money).
 */
export async function applySettlementStatus(txn, { status, utr = "", failureReason = "", payoutId = "", source = "provider", actorId = null }) {
  const providerStatus = String(status || "").toLowerCase();
  const isSuccess = SUCCESS_STATUSES.has(providerStatus);
  const isFailure = FAILURE_STATUSES.has(providerStatus);
  const reference = txn.reference;
  const amount = Math.abs(Number(txn.amount) || 0);

  if (!isSuccess && !isFailure) {
    await Transaction.updateOne(
      { _id: txn._id, status: { $in: ["Pending", "Processing"] } },
      {
        $set: {
          "meta.payoutStatus": providerStatus.toUpperCase() || "PROCESSING",
          ...(payoutId ? { "meta.payoutId": payoutId } : {}),
        },
      },
    );
    return Transaction.findById(txn._id).lean();
  }

  const fromStatuses = isFailure && providerStatus === "reversed" ? ["Pending", "Processing", "Settled"] : ["Pending", "Processing"];
  const session = await mongoose.startSession();
  let updated = null;
  try {
    await session.withTransaction(async () => {
      updated = await Transaction.findOneAndUpdate(
        { _id: txn._id, status: { $in: fromStatuses } },
        {
          $set: {
            status: isSuccess ? "Settled" : "Failed",
            "meta.payoutStatus": providerStatus.toUpperCase(),
            ...(utr ? { "meta.utr": String(utr).slice(0, 60) } : {}),
            ...(payoutId ? { "meta.payoutId": payoutId } : {}),
            ...(isFailure ? { "meta.failureReason": String(failureReason || providerStatus).slice(0, 300) } : {}),
            [isSuccess ? "meta.settledAt" : "meta.failedAt"]: new Date(),
            "meta.confirmedBy": source,
          },
          $push: {
            "meta.history": {
              status: providerStatus.toUpperCase(),
              at: new Date(),
              source,
              note: isSuccess ? `Paid to bank${utr ? ` (UTR ${utr})` : ""}` : `Payout failed: ${failureReason || providerStatus}. Amount returned to wallet.`,
            },
          },
        },
        { new: true, session },
      );
      if (!updated) return;

      const wallet = await getOrCreateWallet(OWNER_TYPE.SELLER, updated.user, { session });
      await createLedgerEntry(
        {
          walletId: wallet._id,
          actorType: OWNER_TYPE.SELLER,
          actorId: updated.user,
          type: LEDGER_TRANSACTION_TYPE.SELLER_SETTLEMENT,
          direction: isSuccess ? LEDGER_DIRECTION.DEBIT : LEDGER_DIRECTION.CREDIT,
          amount,
          status: LEDGER_STATUS.COMPLETED,
          reference,
          correlationId: reference,
          description: isSuccess
            ? `Settlement paid to seller bank${utr ? ` (UTR ${utr})` : ""}`
            : `Settlement failed (${failureReason || providerStatus}); amount restored to wallet`,
          idempotencyKey: `${reference}-${isSuccess ? "PAID" : providerStatus === "reversed" ? "REVERSED" : "FAILED"}`,
          metadata: { source, actorId: actorId ? String(actorId) : null, utr: utr || "" },
        },
        { session },
      );
    });
  } finally {
    session.endSession();
  }

  if (updated && isFailure) {
    // Money is back in the wallet: re-activate a seller suspended for low balance.
    try {
      const { enforceSellerWalletStatus } = await import("./sellerCommissionService.js");
      await enforceSellerWalletStatus(updated.user);
    } catch (e) {
      console.error("Seller wallet rules after failed settlement:", e.message);
    }
  }
  return updated || Transaction.findById(txn._id).lean();
}

/** Ensures the seller has a RazorpayX contact + fund account for the current bank account. */
async function ensureFundAccount(sellerId) {
  const seller = await Seller.findById(sellerId).select("name shopName email phone paymentDetails isVerified applicationStatus").lean();
  if (!seller) throw Object.assign(new Error("Seller not found"), { retryable: false });
  if (!isSellerEligible(seller)) {
    throw Object.assign(new Error("Seller bank account is no longer verified"), { retryable: false });
  }
  const pd = seller.paymentDetails;
  const key = bankKey(pd);
  if (pd.payoutFundAccountId && pd.payoutFundAccountFor === key) return pd.payoutFundAccountId;

  let contactId = pd.payoutContactId;
  if (!contactId) {
    contactId = await createContact({
      name: pd.accountHolderName || seller.shopName || seller.name,
      email: seller.email,
      phone: seller.phone,
      referenceId: String(seller._id),
    });
    await Seller.updateOne({ _id: seller._id }, { $set: { "paymentDetails.payoutContactId": contactId } });
  }
  const fundAccountId = await createBankFundAccount({
    contactId,
    name: pd.accountHolderName || seller.shopName || seller.name,
    ifsc: pd.ifsc,
    accountNumber: pd.accountNumber,
  });
  await Seller.updateOne(
    { _id: seller._id },
    { $set: { "paymentDetails.payoutFundAccountId": fundAccountId, "paymentDetails.payoutFundAccountFor": key } },
  );
  return fundAccountId;
}

/** Sends a reserved settlement to the payout provider (safe to call again: same idempotency key). */
export async function dispatchSettlement(txn) {
  if (!txn || txn.status !== "Processing" || !txn.meta?.settlement) return txn;
  if (!isRazorpayXConfigured()) return txn; // stays reserved; admin can pay manually with the bank UTR

  await Transaction.updateOne(
    { _id: txn._id, status: "Processing" },
    { $inc: { "meta.attempts": 1 }, $set: { "meta.provider": "RAZORPAYX", "meta.lastAttemptAt": new Date() } },
  );

  try {
    let payout;
    if (txn.meta.payoutId) {
      payout = await fetchPayout(txn.meta.payoutId);
    } else {
      const fundAccountId = await ensureFundAccount(txn.user);
      payout = await createPayout({
        fundAccountId,
        amountPaise: txn.meta.amountPaise,
        referenceId: txn.reference,
        narration: "Seller settlement",
        idempotencyKey: txn.reference,
      });
    }
    return applySettlementStatus(txn, {
      status: payout.status,
      utr: payout.utr || "",
      payoutId: payout.id,
      failureReason: payout.status_details?.description || payout.failure_reason || "",
      source: "provider_api",
    });
  } catch (error) {
    if (error.retryable === false || (error.providerStatus && error.providerStatus < 500 && error.providerStatus !== 429)) {
      // Rejected by the provider (bad account etc.): release the reserved amount.
      return applySettlementStatus(txn, { status: "failed", failureReason: error.message, source: "provider_api" });
    }
    await Transaction.updateOne(
      { _id: txn._id, status: "Processing" },
      { $set: { "meta.payoutStatus": "RETRY", "meta.failureReason": String(error.message).slice(0, 300) } },
    );
    await pushHistory(txn._id, { status: "RETRY", note: `Provider not reachable: ${error.message}` });
    return Transaction.findById(txn._id).lean();
  }
}

/**
 * Scheduler entry point. Creates today's settlements once the configured IST
 * time has passed, and retries settlements that could not reach the provider.
 */
export async function runSellerSettlements({ now = new Date(), force = false, trigger = "schedule" } = {}) {
  const settings = await getSettlementSettings();
  const result = { created: 0, dispatched: 0, skipped: false };
  const { dateKey, minutes } = istParts(now);

  if ((settings.enabled && minutes >= settings.timeMinutes) || force) {
    const sellers = await Seller.find({
      isVerified: true,
      applicationStatus: "approved",
      "paymentDetails.bankVerifiedAt": { $ne: null },
    })
      .select("name shopName paymentDetails isVerified applicationStatus")
      .lean();
    for (const seller of sellers) {
      try {
        const txn = await createSettlementForSeller(seller, settings, { dateKey, trigger });
        if (txn) {
          result.created += 1;
          await dispatchSettlement(txn.toObject ? txn.toObject() : txn);
          result.dispatched += 1;
        }
      } catch (error) {
        console.error(`Seller settlement failed for ${seller._id}:`, error.message);
      }
    }
  } else {
    result.skipped = true;
  }

  // Retry settlements whose provider call did not complete (same idempotency key).
  if (settings.providerConfigured) {
    const stale = await Transaction.find({
      type: "Withdrawal",
      status: "Processing",
      "meta.settlement": true,
      "meta.payoutStatus": { $in: ["QUEUED", "RETRY", "AWAITING_PROVIDER"] },
      "meta.attempts": { $lt: 10 },
      updatedAt: { $lt: new Date(now.getTime() - 2 * 60 * 1000) },
    })
      .limit(50)
      .lean();
    for (const txn of stale) {
      try {
        await dispatchSettlement(txn);
        result.dispatched += 1;
      } catch (error) {
        console.error(`Settlement retry failed for ${txn.reference}:`, error.message);
      }
    }
  }
  return result;
}

/** Webhook: payout.* events from RazorpayX (signature already verified). */
export async function handlePayoutWebhookEvent(event) {
  const payout = event?.payload?.payout?.entity;
  if (!payout?.id && !payout?.reference_id) return { ignored: true };
  const txn = await Transaction.findOne({
    type: "Withdrawal",
    "meta.settlement": true,
    $or: [
      ...(payout.id ? [{ "meta.payoutId": payout.id }] : []),
      ...(payout.reference_id ? [{ reference: payout.reference_id }] : []),
    ],
  }).lean();
  if (!txn) return { ignored: true };
  if (Number(payout.amount) && Number(payout.amount) !== Number(txn.meta?.amountPaise)) {
    console.error(`Payout amount mismatch for ${txn.reference}: ${payout.amount} vs ${txn.meta?.amountPaise}`);
    return { ignored: true, reason: "amount_mismatch" };
  }
  await applySettlementStatus(txn, {
    status: payout.status,
    utr: payout.utr || "",
    payoutId: payout.id,
    failureReason: payout.status_details?.description || payout.failure_reason || "",
    source: "provider_webhook",
  });
  return { ok: true };
}

/* ---------------- Admin ---------------- */

export function displaySettlementStatus(txn) {
  if (txn.status === "Settled") return "COMPLETED";
  if (txn.status === "Failed") return "FAILED";
  if (txn.meta?.payoutId && !["QUEUED", "RETRY", "AWAITING_PROVIDER"].includes(txn.meta?.payoutStatus)) return "PROCESSING";
  return "PENDING";
}

const STATUS_FILTER = {
  COMPLETED: { status: "Settled" },
  FAILED: { status: "Failed" },
  PROCESSING: { status: "Processing", "meta.payoutId": { $nin: ["", null] }, "meta.payoutStatus": { $nin: ["QUEUED", "RETRY", "AWAITING_PROVIDER"] } },
  PENDING: { status: { $in: ["Pending", "Processing"] }, $or: [{ "meta.payoutId": { $in: ["", null] } }, { "meta.payoutStatus": { $in: ["QUEUED", "RETRY", "AWAITING_PROVIDER"] } }] },
};

export async function adminListSettlements({ status, sellerId, page = 1, limit = 25 } = {}) {
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const perPage = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
  const base = { type: "Withdrawal", userModel: "Seller", "meta.settlement": true };
  if (sellerId && mongoose.Types.ObjectId.isValid(String(sellerId))) base.user = new mongoose.Types.ObjectId(String(sellerId));
  const filter = { ...base, ...(STATUS_FILTER[status] || {}) };

  const [items, total, counts, settings] = await Promise.all([
    Transaction.find(filter).sort({ createdAt: -1 }).skip((pageNum - 1) * perPage).limit(perPage).populate("user", "shopName name phone").lean(),
    Transaction.countDocuments(filter),
    Promise.all(
      Object.entries(STATUS_FILTER).map(async ([key, f]) => {
        const [row] = await Transaction.aggregate([
          { $match: { ...base, ...f } },
          { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: { $abs: "$amount" } } } },
        ]);
        return [key, { count: row?.count || 0, amount: round2(row?.amount || 0) }];
      }),
    ),
    getSettlementSettings(),
  ]);

  return {
    items: items.map((t) => ({
      _id: String(t._id),
      settlementId: t.reference,
      seller: t.user ? { _id: String(t.user._id), name: t.user.shopName || t.user.name || "Seller", phone: t.user.phone || "" } : null,
      amount: Math.abs(t.amount),
      amountPaise: t.meta?.amountPaise || Math.round(Math.abs(t.amount) * 100),
      status: displaySettlementStatus(t),
      provider: t.meta?.provider || "",
      payoutStatus: t.meta?.payoutStatus || "",
      payoutId: t.meta?.payoutId || "",
      utr: t.meta?.utr || "",
      failureReason: t.meta?.failureReason || "",
      bank: t.meta?.bank || {},
      attempts: t.meta?.attempts || 0,
      history: t.meta?.history || [],
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    })),
    total,
    page: pageNum,
    totalPages: Math.ceil(total / perPage) || 1,
    summary: Object.fromEntries(counts),
    settings: {
      enabled: settings.enabled,
      time: settings.time,
      minAmount: settings.minAmount,
      keepBalance: settings.keepBalance,
      providerConfigured: settings.providerConfigured,
      timezone: TZ,
    },
  };
}

/** Seller wallet balances + settlement eligibility for the admin dashboard. */
export async function adminSellerWalletBalances({ search = "", page = 1, limit = 25 } = {}) {
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const perPage = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
  const filter = { applicationStatus: { $in: ["approved", "suspended"] } };
  const term = String(search || "").trim();
  if (term) {
    const safe = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [{ shopName: { $regex: safe, $options: "i" } }, { name: { $regex: safe, $options: "i" } }, { phone: { $regex: safe } }];
  }
  const [sellers, total, settings] = await Promise.all([
    Seller.find(filter).select("shopName name phone isVerified applicationStatus paymentDetails").sort({ createdAt: -1 }).skip((pageNum - 1) * perPage).limit(perPage).lean(),
    Seller.countDocuments(filter),
    getSettlementSettings(),
  ]);
  const ids = sellers.map((s) => s._id);
  const rows = ids.length
    ? await Transaction.aggregate([
        { $match: { user: { $in: ids }, userModel: "Seller" } },
        {
          $group: {
            _id: "$user",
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
            onHold: {
              $sum: { $cond: [{ $and: [{ $eq: ["$type", "Order Payment"] }, { $eq: ["$status", "Pending"] }] }, "$amount", 0] },
            },
          },
        },
      ])
    : [];
  const byId = new Map(rows.map((r) => [String(r._id), r]));
  return {
    items: sellers.map((s) => {
      const r = byId.get(String(s._id)) || {};
      const available = round2((r.settled || 0) - (r.reserved || 0));
      const pd = s.paymentDetails || {};
      return {
        _id: String(s._id),
        name: s.shopName || s.name || "Seller",
        phone: s.phone || "",
        kycVerified: s.isVerified === true && s.applicationStatus === "approved",
        bank: {
          accountHolderName: pd.accountHolderName || "",
          accountNumber: pd.accountNumber || "",
          ifsc: pd.ifsc || "",
          verified: !!(pd.bankVerifiedAt && pd.bankVerifiedAccount === bankKey(pd)),
          verifiedAt: pd.bankVerifiedAt || null,
        },
        availableBalance: available,
        reservedForPayout: round2(r.reserved || 0),
        onHold: round2(r.onHold || 0),
        settleable: Math.max(0, round2(available - settings.keepBalance)),
        eligible: isSellerEligible(s),
      };
    }),
    total,
    page: pageNum,
    totalPages: Math.ceil(total / perPage) || 1,
  };
}

export async function setSellerBankVerified({ sellerId, verified }) {
  if (!mongoose.Types.ObjectId.isValid(String(sellerId))) throw httpError(404, "Seller not found");
  const seller = await Seller.findById(sellerId).select("paymentDetails").lean();
  if (!seller) throw httpError(404, "Seller not found");
  const pd = seller.paymentDetails || {};
  if (verified) {
    if (!/^\d{6,18}$/.test(String(pd.accountNumber || "")) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(pd.ifsc || "").toUpperCase())) {
      throw httpError(400, "Seller has not added a valid bank account (account number + IFSC)");
    }
    await Seller.updateOne(
      { _id: sellerId },
      { $set: { "paymentDetails.bankVerifiedAt": new Date(), "paymentDetails.bankVerifiedAccount": bankKey(pd) } },
    );
  } else {
    await Seller.updateOne(
      { _id: sellerId },
      { $set: { "paymentDetails.bankVerifiedAt": null, "paymentDetails.bankVerifiedAccount": "" } },
    );
  }
  return { verified: !!verified };
}

async function findSettlement(id) {
  if (!mongoose.Types.ObjectId.isValid(String(id))) throw httpError(404, "Settlement not found");
  const txn = await Transaction.findOne({ _id: id, type: "Withdrawal", "meta.settlement": true }).lean();
  if (!txn) throw httpError(404, "Settlement not found");
  return txn;
}

/** Admin paid the seller from the company bank (provider not used): needs the bank UTR. */
export async function adminCompleteSettlement({ id, utr, adminId }) {
  const txn = await findSettlement(id);
  const cleanUtr = String(utr || "").replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z0-9]{6,30}$/.test(cleanUtr)) throw httpError(400, "Enter the bank UTR of the transfer (6-30 letters or digits)");
  if (txn.status !== "Processing" && txn.status !== "Pending") throw httpError(409, "This settlement is already closed");
  if (txn.meta?.payoutId && !["AWAITING_PROVIDER", "RETRY", "QUEUED"].includes(txn.meta?.payoutStatus)) {
    throw httpError(409, "This settlement is with the payout provider. Wait for the provider result.");
  }
  if (await Transaction.exists({ _id: { $ne: txn._id }, "meta.settlement": true, "meta.utr": cleanUtr })) {
    throw httpError(409, "This UTR is already used for another settlement");
  }
  return applySettlementStatus(txn, { status: "processed", utr: cleanUtr, source: "admin_manual", actorId: adminId });
}

export async function adminFailSettlement({ id, reason, adminId }) {
  const txn = await findSettlement(id);
  const cleanReason = String(reason || "").trim().slice(0, 300);
  if (cleanReason.length < 3) throw httpError(400, "Please enter the reason");
  if (txn.status !== "Processing" && txn.status !== "Pending") throw httpError(409, "This settlement is already closed");
  if (txn.meta?.payoutId && !["AWAITING_PROVIDER", "RETRY", "QUEUED"].includes(txn.meta?.payoutStatus)) {
    throw httpError(409, "This settlement is with the payout provider. Wait for the provider result.");
  }
  return applySettlementStatus(txn, { status: "failed", failureReason: cleanReason, source: "admin_manual", actorId: adminId });
}

export async function adminRetrySettlement({ id }) {
  const txn = await findSettlement(id);
  if (txn.status !== "Processing") throw httpError(409, "Only an open settlement can be retried");
  if (!isRazorpayXConfigured()) throw httpError(400, "Payout provider is not configured");
  return dispatchSettlement(txn);
}
