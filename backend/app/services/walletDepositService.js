import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import { v2 as cloudinary } from "cloudinary";
import axios from "axios";

import WalletDeposit, { DEPOSIT_STATUS, DEPOSIT_OWNER_TYPES } from "../models/walletDeposit.js";
import Transaction from "../models/transaction.js";
import Setting from "../models/setting.js";
import Customer from "../models/customer.js";
import Seller from "../models/seller.js";
import Delivery from "../models/delivery.js";
import { createLedgerEntry } from "./finance/ledgerService.js";
import { getOrCreateWallet } from "./finance/walletService.js";
import { LEDGER_DIRECTION, LEDGER_TRANSACTION_TYPE, OWNER_TYPE, isWalletRedemptionReducesPayableEnabled } from "../constants/finance.js";
import { checkFile } from "../laundry/utils/files.js";

/**
 * Wallet deposits by bank transfer (customer / seller / rider):
 *   submit (amount + UTR + receipt)  →  PENDING
 *   admin checks the company bank    →  APPROVED (wallet credited once) / REJECTED
 *
 * Money is handled in integer paise here; the existing wallets keep rupees, so
 * the credit converts once (paise / 100) at approval.
 */

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const MAX_PENDING_PER_OWNER = 5;
const UTR_PATTERN = /^[A-Z0-9]{6,30}$/;

const RECEIPT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../private_uploads/wallet-receipts",
);
const receiptRoot = () =>
  process.env.WALLET_RECEIPT_DIR ? path.resolve(process.env.WALLET_RECEIPT_DIR) : RECEIPT_ROOT;

const MIME_BY_EXT = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };

const OWNER_MODEL = { CUSTOMER: "User", SELLER: "Seller", DELIVERY_PARTNER: "Delivery" };

export const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/** "125.5" / 125.5 → 12550 paise. Rejects more than 2 decimals, zero and negatives. */
export function rupeesToPaise(value) {
  const text = String(value ?? "").trim();
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return null;
  const paise = Math.round(Number(text) * 100);
  return Number.isSafeInteger(paise) && paise > 0 ? paise : null;
}

export const paiseToRupees = (paise) => Math.round(Number(paise) || 0) / 100;

function storageProvider() {
  return String(process.env.STORAGE_PROVIDER || "local").trim().toLowerCase();
}

function configureCloudinary() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

/** Stores the receipt privately: never in the public uploads folder, never as a public Cloudinary asset. */
async function saveReceipt(file) {
  if (!file?.buffer?.length) throw httpError(400, "Please upload the payment receipt");
  if (file.size > MAX_RECEIPT_BYTES || file.buffer.length > MAX_RECEIPT_BYTES) {
    throw httpError(400, "Receipt must be under 5 MB");
  }
  let extension;
  try {
    extension = checkFile(file, { allowPdf: true });
  } catch {
    throw httpError(400, "Receipt must be a JPG, PNG, WEBP or PDF file");
  }
  const mimeType = MIME_BY_EXT[extension];

  if (storageProvider() === "cloudinary") {
    configureCloudinary();
    const resourceType = extension === "pdf" ? "raw" : "image";
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: "wallet-receipts", type: "private", resource_type: resourceType, public_id: crypto.randomUUID() + (resourceType === "raw" ? ".pdf" : "") },
        (error, res) => (error ? reject(error) : resolve(res)),
      );
      stream.end(file.buffer);
    });
    return {
      storage: "cloudinary",
      key: JSON.stringify({ publicId: result.public_id, format: result.format || extension, resourceType }),
      mimeType,
      size: file.buffer.length,
    };
  }

  const relative = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${extension}`;
  const target = path.join(receiptRoot(), relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, file.buffer, { flag: "wx" });
  return { storage: "local", key: relative, mimeType, size: file.buffer.length };
}

async function removeReceipt(receipt) {
  if (!receipt?.key) return;
  try {
    if (receipt.storage === "local") {
      const target = path.join(receiptRoot(), receipt.key);
      if (target.startsWith(receiptRoot())) await fs.rm(target, { force: true });
    } else if (receipt.storage === "cloudinary") {
      configureCloudinary();
      const { publicId, resourceType } = JSON.parse(receipt.key);
      await cloudinary.uploader.destroy(publicId, { type: "private", resource_type: resourceType });
    }
  } catch {
    // An orphaned private file is harmless; the request itself was not saved.
  }
}

/** Returns { buffer, mimeType } for an authorised viewer. */
export async function readReceipt(deposit) {
  const receipt = deposit?.receipt;
  if (!receipt?.key) throw httpError(404, "Receipt not found");
  if (receipt.storage === "local") {
    const target = path.join(receiptRoot(), receipt.key);
    if (!target.startsWith(receiptRoot())) throw httpError(404, "Receipt not found");
    try {
      return { buffer: await fs.readFile(target), mimeType: receipt.mimeType };
    } catch {
      throw httpError(404, "Receipt file is not available on this server");
    }
  }
  configureCloudinary();
  const { publicId, format, resourceType } = JSON.parse(receipt.key);
  const url = cloudinary.utils.private_download_url(publicId, resourceType === "raw" ? "" : format, {
    resource_type: resourceType,
    type: "private",
    expires_at: Math.floor(Date.now() / 1000) + 120,
  });
  const res = await axios.get(url, { responseType: "arraybuffer", timeout: 15000, maxContentLength: MAX_RECEIPT_BYTES + 1024 });
  return { buffer: Buffer.from(res.data), mimeType: receipt.mimeType };
}

export async function getDepositSettings() {
  const s = (await Setting.findOne().select("companyBankDetails walletDepositMinAmount").lean()) || {};
  const bank = s.companyBankDetails || {};
  return {
    companyBank: {
      accountHolderName: bank.accountHolderName || "",
      bankName: bank.bankName || "",
      accountNumber: bank.accountNumber || "",
      ifsc: bank.ifsc || "",
      upiId: bank.upiId || "",
      qrImage: bank.qrImage || "",
    },
    minAmount: Math.max(1, Number(s.walletDepositMinAmount ?? 1)),
  };
}

const hasCompanyBank = (b) => !!((b.accountNumber && b.ifsc) || b.upiId || b.qrImage);

const newDepositId = () =>
  `DEP${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

export function publicDeposit(d) {
  return {
    _id: String(d._id),
    depositId: d.depositId,
    ownerType: d.ownerType,
    amount: paiseToRupees(d.amountPaise),
    amountPaise: d.amountPaise,
    utr: d.utr,
    status: d.status,
    adminNote: d.adminNote || "",
    reviewedAt: d.reviewedAt || null,
    createdAt: d.createdAt,
    receiptType: d.receipt?.mimeType === "application/pdf" ? "pdf" : "image",
  };
}

export async function createDeposit({ ownerType, ownerId, amount, utr, file }) {
  if (!DEPOSIT_OWNER_TYPES.includes(ownerType)) throw httpError(400, "Invalid wallet");
  if (!mongoose.Types.ObjectId.isValid(String(ownerId))) throw httpError(401, "Please log in again");

  const amountPaise = rupeesToPaise(amount);
  if (!amountPaise) throw httpError(400, "Please enter a valid amount (up to 2 decimals)");

  const cleanUtr = String(utr || "").replace(/\s/g, "").toUpperCase();
  if (!UTR_PATTERN.test(cleanUtr)) {
    throw httpError(400, "Please enter a valid UTR / Transaction ID (6-30 letters or digits)");
  }

  const { companyBank, minAmount } = await getDepositSettings();
  if (!hasCompanyBank(companyBank)) {
    throw httpError(400, "Company bank details are not set yet. Please try again later.");
  }
  if (amountPaise < Math.round(minAmount * 100)) {
    throw httpError(400, `Minimum deposit amount is ₹${minAmount}`);
  }

  const pending = await WalletDeposit.countDocuments({ ownerType, ownerId, status: DEPOSIT_STATUS.PENDING });
  if (pending >= MAX_PENDING_PER_OWNER) {
    throw httpError(429, "You already have pending deposit requests. Please wait for admin verification.");
  }
  if (await WalletDeposit.exists({ utrLock: cleanUtr })) {
    throw httpError(409, "This UTR / Transaction ID is already submitted");
  }

  const receipt = await saveReceipt(file);
  try {
    const deposit = await WalletDeposit.create({
      depositId: newDepositId(),
      ownerType,
      ownerId,
      amountPaise,
      utr: cleanUtr,
      utrLock: cleanUtr,
      receipt,
      status: DEPOSIT_STATUS.PENDING,
      history: [{ action: "SUBMITTED", by: ownerId, byRole: ownerType }],
    });
    return deposit;
  } catch (error) {
    await removeReceipt(receipt);
    if (error?.code === 11000) throw httpError(409, "This UTR / Transaction ID is already submitted");
    throw error;
  }
}

export async function listOwnerDeposits({ ownerType, ownerId, page = 1, limit = 20 }) {
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const perPage = Math.min(50, Math.max(1, parseInt(limit, 10) || 20));
  const filter = { ownerType, ownerId };
  const [items, total, pendingAgg, settings] = await Promise.all([
    WalletDeposit.find(filter).sort({ createdAt: -1 }).skip((pageNum - 1) * perPage).limit(perPage).lean(),
    WalletDeposit.countDocuments(filter),
    WalletDeposit.aggregate([
      { $match: { ownerType, ownerId: new mongoose.Types.ObjectId(String(ownerId)), status: DEPOSIT_STATUS.PENDING } },
      { $group: { _id: null, paise: { $sum: "$amountPaise" }, count: { $sum: 1 } } },
    ]),
    getDepositSettings(),
  ]);
  return {
    items: items.map(publicDeposit),
    total,
    page: pageNum,
    totalPages: Math.ceil(total / perPage) || 1,
    pendingAmount: paiseToRupees(pendingAgg[0]?.paise || 0),
    pendingCount: pendingAgg[0]?.count || 0,
    companyBank: settings.companyBank,
    minAmount: settings.minAmount,
  };
}

export async function getOwnerDeposit({ ownerType, ownerId, id }) {
  if (!mongoose.Types.ObjectId.isValid(String(id))) throw httpError(404, "Deposit not found");
  const deposit = await WalletDeposit.findOne({ _id: id, ownerType, ownerId }).lean();
  if (!deposit) throw httpError(404, "Deposit not found");
  return deposit;
}

async function attachOwners(items) {
  const ids = { CUSTOMER: [], SELLER: [], DELIVERY_PARTNER: [] };
  for (const d of items) ids[d.ownerType]?.push(d.ownerId);
  const [customers, sellers, riders] = await Promise.all([
    ids.CUSTOMER.length ? Customer.find({ _id: { $in: ids.CUSTOMER } }).select("name phone").lean() : [],
    ids.SELLER.length ? Seller.find({ _id: { $in: ids.SELLER } }).select("name shopName phone").lean() : [],
    ids.DELIVERY_PARTNER.length ? Delivery.find({ _id: { $in: ids.DELIVERY_PARTNER } }).select("name phone").lean() : [],
  ]);
  const map = new Map();
  for (const c of customers) map.set(`CUSTOMER:${c._id}`, { name: c.name || "Customer", phone: c.phone || "" });
  for (const s of sellers) map.set(`SELLER:${s._id}`, { name: s.shopName || s.name || "Seller", phone: s.phone || "" });
  for (const r of riders) map.set(`DELIVERY_PARTNER:${r._id}`, { name: r.name || "Delivery partner", phone: r.phone || "" });
  return items.map((d) => ({
    ...publicDeposit(d),
    ownerId: String(d.ownerId),
    owner: map.get(`${d.ownerType}:${d.ownerId}`) || { name: "Unknown", phone: "" },
    reviewedBy: d.reviewedBy ? String(d.reviewedBy) : null,
    creditReference: d.creditReference || "",
    history: (d.history || []).map((h) => ({ action: h.action, byRole: h.byRole, note: h.note, at: h.at })),
  }));
}

export async function adminListDeposits({ status, ownerType, search, page = 1, limit = 25 } = {}) {
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const perPage = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
  const filter = {};
  if (Object.values(DEPOSIT_STATUS).includes(status)) filter.status = status;
  if (DEPOSIT_OWNER_TYPES.includes(ownerType)) filter.ownerType = ownerType;
  const term = String(search || "").trim().toUpperCase();
  if (term) {
    const safe = term.replace(/[^A-Z0-9]/g, "");
    if (safe) filter.$or = [{ utr: { $regex: safe } }, { depositId: { $regex: safe } }];
  }

  const [items, total, summary] = await Promise.all([
    WalletDeposit.find(filter).sort({ createdAt: -1 }).skip((pageNum - 1) * perPage).limit(perPage).lean(),
    WalletDeposit.countDocuments(filter),
    WalletDeposit.aggregate([{ $group: { _id: "$status", count: { $sum: 1 }, paise: { $sum: "$amountPaise" } } }]),
  ]);
  const totals = {};
  for (const s of Object.values(DEPOSIT_STATUS)) totals[s] = { count: 0, amount: 0 };
  for (const row of summary) totals[row._id] = { count: row.count, amount: paiseToRupees(row.paise) };

  return {
    items: await attachOwners(items),
    total,
    page: pageNum,
    totalPages: Math.ceil(total / perPage) || 1,
    summary: totals,
  };
}

export async function getDepositById(id) {
  if (!mongoose.Types.ObjectId.isValid(String(id))) throw httpError(404, "Deposit not found");
  const deposit = await WalletDeposit.findById(id).lean();
  if (!deposit) throw httpError(404, "Deposit not found");
  return deposit;
}

/** Credits the owner's existing wallet inside the approval transaction. */
async function creditOwnerWallet(deposit, session) {
  const amount = paiseToRupees(deposit.amountPaise);
  const reference = `DEP-${deposit.depositId}`;
  const userModel = OWNER_MODEL[deposit.ownerType];

  // Legacy wallet ledger that the customer / seller / rider balances are read from.
  // `reference` is unique, so a second credit for the same deposit is impossible.
  await Transaction.create(
    [{
      user: deposit.ownerId,
      userModel,
      type: "Wallet Deposit",
      amount,
      status: "Settled",
      reference,
      meta: { depositId: deposit.depositId, utr: deposit.utr, amountPaise: deposit.amountPaise },
    }],
    { session },
  );

  if (deposit.ownerType === "CUSTOMER") {
    const existing = await Customer.findById(deposit.ownerId).select("walletBalance").session(session).lean();
    if (!existing) throw httpError(404, "Customer not found");
    const { creditCustomerWallet } = await import("../controller/customerAuthController.js");
    await creditCustomerWallet({
      customerId: deposit.ownerId,
      amount,
      reference,
      existing,
      session,
      description: `Wallet deposit ${deposit.depositId} (UTR ${deposit.utr})`,
    });
  }

  // Double entry: company bank (admin) receives the money, the owner's wallet owes it.
  const ownerWallet = await getOrCreateWallet(deposit.ownerType, deposit.ownerId, { session });
  const adminWallet = await getOrCreateWallet(OWNER_TYPE.ADMIN, null, { session });
  const common = {
    type: LEDGER_TRANSACTION_TYPE.WALLET_DEPOSIT,
    amount,
    reference,
    correlationId: reference,
    metadata: { depositId: deposit.depositId, utr: deposit.utr, amountPaise: deposit.amountPaise },
  };
  // When the canonical customer wallet is enabled, creditCustomerWallet already wrote the customer's credit row.
  const customerAlreadyLedgered = deposit.ownerType === "CUSTOMER" && isWalletRedemptionReducesPayableEnabled();
  if (!customerAlreadyLedgered) {
    await createLedgerEntry(
      {
        ...common,
        walletId: ownerWallet._id,
        actorType: deposit.ownerType,
        actorId: deposit.ownerId,
        direction: LEDGER_DIRECTION.CREDIT,
        description: `Wallet deposit approved (UTR ${deposit.utr})`,
        idempotencyKey: `${reference}-WALLET`,
      },
      { session },
    );
  }
  await createLedgerEntry(
    {
      ...common,
      walletId: adminWallet._id,
      actorType: OWNER_TYPE.ADMIN,
      actorId: null,
      direction: LEDGER_DIRECTION.DEBIT,
      description: `Company bank receipt for deposit ${deposit.depositId} (UTR ${deposit.utr})`,
      idempotencyKey: `${reference}-BANK`,
    },
    { session },
  );
  return reference;
}

export async function approveDeposit({ id, adminId, note = "" }) {
  if (!mongoose.Types.ObjectId.isValid(String(id))) throw httpError(404, "Deposit not found");
  const cleanNote = String(note || "").trim().slice(0, 300);
  const session = await mongoose.startSession();
  let approved;
  try {
    await session.withTransaction(async () => {
      const now = new Date();
      approved = await WalletDeposit.findOneAndUpdate(
        { _id: id, status: DEPOSIT_STATUS.PENDING },
        {
          $set: { status: DEPOSIT_STATUS.APPROVED, reviewedBy: adminId || null, reviewedAt: now, adminNote: cleanNote },
          $push: { history: { action: "APPROVED", by: adminId || null, byRole: "ADMIN", note: cleanNote, at: now } },
        },
        { new: true, session },
      );
      if (!approved) {
        const exists = await WalletDeposit.exists({ _id: id }).session(session);
        throw httpError(exists ? 409 : 404, exists ? "This deposit was already processed" : "Deposit not found");
      }
      const reference = await creditOwnerWallet(approved, session);
      approved.creditReference = reference;
      await approved.save({ session });
    });
  } catch (error) {
    if (error?.code === 11000) throw httpError(409, "This deposit was already credited");
    throw error;
  } finally {
    session.endSession();
  }

  if (approved.ownerType === "DELIVERY_PARTNER") {
    // Rider earnings / balance are cached briefly; show the new balance right away.
    try {
      const { buildKey, invalidate } = await import("./cacheService.js");
      await invalidate(buildKey("delivery", "earnings", String(approved.ownerId)));
    } catch {
      // Cache refresh is best-effort.
    }
    // New rider: onboarding fee from the wallet once the money is there.
    try {
      const { chargeRiderOnboardingFeeFromWallet } = await import("./delivery/deliveryEarningsService.js");
      await chargeRiderOnboardingFeeFromWallet(approved.ownerId);
    } catch (e) {
      console.error("Rider onboarding fee after deposit failed:", e.message);
    }
  }

  if (approved.ownerType === "CUSTOMER") {
    // Weekly subscription is deducted automatically once the money is there (skipped while already active).
    try {
      const { chargeWeeklySubscriptionFromWallet } = await import("../controller/customerAuthController.js");
      await chargeWeeklySubscriptionFromWallet(approved.ownerId);
    } catch (e) {
      // 400 = balance still below the fee, 409 = already paid for this week.
      if (![400, 409].includes(e?.statusCode)) {
        console.error("Weekly subscription after deposit failed:", e.message);
      }
    }
  }

  if (approved.ownerType === "SELLER") {
    // Wallet rules: onboarding fee of a new shop, and a seller suspended for low balance is re-activated.
    try {
      const { enforceSellerWalletStatus } = await import("./sellerCommissionService.js");
      await enforceSellerWalletStatus(approved.ownerId);
    } catch (e) {
      console.error("Seller wallet rules after deposit failed:", e.message);
    }
  }
  return approved;
}

export async function rejectDeposit({ id, adminId, note }) {
  if (!mongoose.Types.ObjectId.isValid(String(id))) throw httpError(404, "Deposit not found");
  const cleanNote = String(note || "").trim().slice(0, 300);
  if (cleanNote.length < 3) throw httpError(400, "Please enter the reason for rejection");
  const now = new Date();
  const rejected = await WalletDeposit.findOneAndUpdate(
    { _id: id, status: DEPOSIT_STATUS.PENDING },
    {
      $set: { status: DEPOSIT_STATUS.REJECTED, reviewedBy: adminId || null, reviewedAt: now, adminNote: cleanNote },
      $unset: { utrLock: 1 },
      $push: { history: { action: "REJECTED", by: adminId || null, byRole: "ADMIN", note: cleanNote, at: now } },
    },
    { new: true },
  );
  if (!rejected) {
    const exists = await WalletDeposit.exists({ _id: id });
    throw httpError(exists ? 409 : 404, exists ? "This deposit was already processed" : "Deposit not found");
  }
  return rejected;
}
