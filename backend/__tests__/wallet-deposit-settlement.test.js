/**
 * Wallet deposit → admin approval → wallet credit, order wallet hold → release after
 * delivery OTP, and automatic seller settlement. Runs on an in-memory MongoDB replica
 * set (transactions need one); it never connects to a real database.
 */
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

let replSet;
let svc;
let stl;
let settlementMod;
let Transaction;
let LedgerEntry;
let Setting;
let Seller;
let Customer;
let WalletDeposit;
let receiptDir;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(64)]);
const pngFile = () => ({ buffer: PNG, size: PNG.length, mimetype: "image/png", originalname: "r.png" });

const oid = () => new mongoose.Types.ObjectId();

async function insertSeller(overrides = {}) {
  const _id = oid();
  await Seller.collection.insertOne({
    _id,
    name: "Test Seller",
    shopName: "Test Shop",
    phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`,
    email: "seller@example.test",
    isVerified: true,
    applicationStatus: "approved",
    isActive: true,
    paymentDetails: { accountHolderName: "Test Seller", accountNumber: "123456789012", ifsc: "SBIN0001234", bankVerifiedAt: null, bankVerifiedAccount: "" },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
  return _id;
}

async function sellerBalance(sellerId) {
  const { getSellerWalletBalance } = await import("../app/services/sellerCommissionService.js");
  return getSellerWalletBalance(sellerId);
}

beforeAll(async () => {
  process.env.STORAGE_PROVIDER = "local";
  receiptDir = fs.mkdtempSync(path.join(os.tmpdir(), "wallet-receipts-"));
  process.env.WALLET_RECEIPT_DIR = receiptDir;
  delete process.env.RAZORPAYX_ACCOUNT_NUMBER;
  process.env.RAZORPAYX_WEBHOOK_SECRET = "test_webhook_secret";
  process.env.WALLET_REDEMPTION_REDUCES_PAYABLE = "false";

  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  await mongoose.connect(replSet.getUri(), { dbName: "wallet_test" });

  svc = await import("../app/services/walletDepositService.js");
  stl = await import("../app/services/sellerSettlementService.js");
  settlementMod = await import("../app/services/orderSettlement.js");
  Transaction = (await import("../app/models/transaction.js")).default;
  LedgerEntry = (await import("../app/models/ledgerEntry.js")).default;
  Setting = (await import("../app/models/setting.js")).default;
  Seller = (await import("../app/models/seller.js")).default;
  Customer = (await import("../app/models/customer.js")).default;
  WalletDeposit = (await import("../app/models/walletDeposit.js")).default;
  await Promise.all([Transaction, LedgerEntry, WalletDeposit, (await import("../app/models/wallet.js")).default].map((m) => m.init()));
  await Setting.create({});
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  if (replSet) await replSet.stop();
  if (receiptDir) fs.rmSync(receiptDir, { recursive: true, force: true });
});

describe("amount handling (paise)", () => {
  test("rupees are converted to integer paise", () => {
    expect(svc.rupeesToPaise("125.5")).toBe(12550);
    expect(svc.rupeesToPaise(99.99)).toBe(9999);
    expect(svc.rupeesToPaise("0")).toBeNull();
    expect(svc.rupeesToPaise("-5")).toBeNull();
    expect(svc.rupeesToPaise("1.234")).toBeNull();
    expect(svc.rupeesToPaise("abc")).toBeNull();
  });
});

describe("wallet deposits", () => {
  test("needs company bank details first", async () => {
    await expect(
      svc.createDeposit({ ownerType: "SELLER", ownerId: oid(), amount: "500", utr: "UTR000001", file: pngFile() }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test("submit → approve credits the seller wallet once (double-entry ledger)", async () => {
    await Setting.updateOne({}, { $set: { companyBankDetails: { accountHolderName: "Co", accountNumber: "999988887777", ifsc: "HDFC0000001", upiId: "", qrImage: "", bankName: "HDFC" }, walletDepositMinAmount: 10 } });
    const sellerId = await insertSeller();

    await expect(svc.createDeposit({ ownerType: "SELLER", ownerId: sellerId, amount: "5", utr: "UTRMIN0001", file: pngFile() }))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.createDeposit({ ownerType: "SELLER", ownerId: sellerId, amount: "500", utr: "UTRTXT0001", file: { buffer: Buffer.from("hello world"), size: 11 } }))
      .rejects.toMatchObject({ statusCode: 400 });

    const deposit = await svc.createDeposit({ ownerType: "SELLER", ownerId: sellerId, amount: "500.50", utr: "utr 1234 5678", file: pngFile() });
    expect(deposit.status).toBe("PENDING");
    expect(deposit.amountPaise).toBe(50050);
    expect(deposit.utr).toBe("UTR12345678");
    expect(await sellerBalance(sellerId)).toBe(0);

    // Same UTR again (any user) is refused.
    await expect(svc.createDeposit({ ownerType: "CUSTOMER", ownerId: oid(), amount: "100", utr: "UTR12345678", file: pngFile() }))
      .rejects.toMatchObject({ statusCode: 409 });

    // Receipt is stored privately and readable through the service.
    const stored = await svc.readReceipt(await WalletDeposit.findById(deposit._id).lean());
    expect(stored.mimeType).toBe("image/png");
    expect(stored.buffer.equals(PNG)).toBe(true);
    expect(fs.existsSync(path.join(receiptDir, deposit.receipt.key))).toBe(true);

    // Two admins approving at the same time → exactly one credit.
    const results = await Promise.allSettled([
      svc.approveDeposit({ id: deposit._id, adminId: oid() }),
      svc.approveDeposit({ id: deposit._id, adminId: oid() }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")[0].reason.statusCode).toBe(409);

    const credits = await Transaction.find({ user: sellerId, type: "Wallet Deposit" }).lean();
    expect(credits).toHaveLength(1);
    expect(credits[0].amount).toBe(500.5);
    expect(credits[0].status).toBe("Settled");
    expect(await sellerBalance(sellerId)).toBe(500.5);

    const ledger = await LedgerEntry.find({ reference: `DEP-${deposit.depositId}` }).lean();
    expect(ledger).toHaveLength(2);
    const credit = ledger.find((l) => l.direction === "CREDIT");
    const debit = ledger.find((l) => l.direction === "DEBIT");
    expect(credit.amount).toBe(debit.amount);
    expect(credit.actorType).toBe("SELLER");
    expect(debit.actorType).toBe("ADMIN");

    const after = await WalletDeposit.findById(deposit._id).lean();
    expect(after.status).toBe("APPROVED");
    expect(after.history.map((h) => h.action)).toEqual(["SUBMITTED", "APPROVED"]);

    // Cannot reject an approved deposit.
    await expect(svc.rejectDeposit({ id: deposit._id, adminId: oid(), note: "wrong" })).rejects.toMatchObject({ statusCode: 409 });
  });

  test("reject keeps the wallet unchanged and frees the UTR", async () => {
    const riderId = oid();
    const deposit = await svc.createDeposit({ ownerType: "DELIVERY_PARTNER", ownerId: riderId, amount: "200", utr: "RIDERUTR01", file: pngFile() });
    await expect(svc.rejectDeposit({ id: deposit._id, adminId: oid(), note: "" })).rejects.toMatchObject({ statusCode: 400 });
    const rejected = await svc.rejectDeposit({ id: deposit._id, adminId: oid(), note: "Not received in bank" });
    expect(rejected.status).toBe("REJECTED");
    expect(await Transaction.countDocuments({ user: riderId })).toBe(0);
    await expect(svc.approveDeposit({ id: deposit._id, adminId: oid() })).rejects.toMatchObject({ statusCode: 409 });
    const again = await svc.createDeposit({ ownerType: "DELIVERY_PARTNER", ownerId: riderId, amount: "200", utr: "RIDERUTR01", file: pngFile() });
    expect(again.status).toBe("PENDING");
  });

  test("customer deposit increases the customer wallet balance", async () => {
    const customerId = oid();
    await Customer.collection.insertOne({ _id: customerId, name: "Cust", phone: "9000000001", walletBalance: 10, createdAt: new Date(), updatedAt: new Date() });
    const deposit = await svc.createDeposit({ ownerType: "CUSTOMER", ownerId: customerId, amount: "250", utr: "CUSTUTR001", file: pngFile() });
    await svc.approveDeposit({ id: deposit._id, adminId: oid() });
    const customer = await Customer.collection.findOne({ _id: customerId });
    expect(customer.walletBalance).toBe(260);
    const list = await svc.listOwnerDeposits({ ownerType: "CUSTOMER", ownerId: customerId });
    expect(list.items[0].status).toBe("APPROVED");
    expect(list.companyBank.accountNumber).toBe("999988887777");
  });
});

describe("order wallet hold", () => {
  test("held wallet money reaches the seller only after the delivery OTP, once", async () => {
    const sellerId = await insertSeller();
    const orderMongoId = oid();
    await Transaction.create({
      user: sellerId,
      userModel: "Seller",
      order: orderMongoId,
      type: "Order Payment",
      amount: 150,
      status: "Pending",
      reference: "SLR-WLT-ORDHOLD1",
      meta: { walletHold: true },
    });
    expect(await sellerBalance(sellerId)).toBe(0);

    // Delivered without OTP (not admin) → stays on hold.
    expect(await settlementMod.releaseOrderWalletHold({ orderType: "delivery" }, "ORDHOLD1")).toBeNull();
    expect(await sellerBalance(sellerId)).toBe(0);

    // OTP verified → released, twice in parallel → credited once.
    const order = { orderType: "delivery", otpValidatedAt: new Date() };
    const [a, b] = await Promise.all([
      settlementMod.releaseOrderWalletHold(order, "ORDHOLD1"),
      settlementMod.releaseOrderWalletHold(order, "ORDHOLD1"),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(await sellerBalance(sellerId)).toBe(150);
    expect(await LedgerEntry.countDocuments({ reference: "SLR-WLT-ORDHOLD1" })).toBe(2);
    expect(await settlementMod.releaseOrderWalletHold(order, "ORDHOLD1")).toBeNull();
  });
});

describe("automatic seller settlement", () => {
  async function fundedSeller(amount, { verified = true } = {}) {
    const sellerId = await insertSeller();
    if (verified) await stl.setSellerBankVerified({ sellerId, verified: true });
    await Transaction.create({ user: sellerId, userModel: "Seller", type: "Wallet Deposit", amount, status: "Settled", reference: `TEST-FUND-${sellerId}` });
    return Seller.findById(sellerId).lean();
  }
  const settings = { minAmount: 100, keepBalance: 100, providerConfigured: false };

  test("IST date / time helper", () => {
    // 2026-01-01 20:00 UTC = 2026-01-02 01:30 IST
    const p = stl.istParts(new Date(Date.UTC(2026, 0, 1, 20, 0)));
    expect(p.dateKey).toBe("20260102");
    expect(p.minutes).toBe(90);
  });

  test("only KYC + bank-verified sellers are settled", async () => {
    const unverified = await fundedSeller(1000, { verified: false });
    expect(stl.isSellerEligible(unverified)).toBe(false);
    expect(await stl.createSettlementForSeller(unverified, settings, { dateKey: "20260101" })).toBeNull();

    const verified = await fundedSeller(1000);
    expect(stl.isSellerEligible(verified)).toBe(true);
    // Bank account changed after verification → not eligible any more.
    expect(stl.isSellerEligible({ ...verified, paymentDetails: { ...verified.paymentDetails, accountNumber: "111122223333" } })).toBe(false);
  });

  test("reserves balance above the minimum once per day, even in parallel", async () => {
    const seller = await fundedSeller(1000);
    const [x, y] = await Promise.all([
      stl.createSettlementForSeller(seller, settings, { dateKey: "20260105" }),
      stl.createSettlementForSeller(seller, settings, { dateKey: "20260105" }),
    ]);
    const created = [x, y].filter(Boolean);
    expect(created).toHaveLength(1);
    expect(created[0].status).toBe("Processing");
    expect(created[0].amount).toBe(-900);
    expect(created[0].meta.amountPaise).toBe(90000);
    expect(created[0].meta.payoutStatus).toBe("AWAITING_PROVIDER");
    expect(await sellerBalance(seller._id)).toBe(100);
    expect(await stl.createSettlementForSeller(seller, settings, { dateKey: "20260105" })).toBeNull();
  });

  test("failed payout restores the balance; completed payout needs a UTR; closed stays closed", async () => {
    const seller = await fundedSeller(600);
    const txn = await stl.createSettlementForSeller(seller, settings, { dateKey: "20260106" });
    expect(await sellerBalance(seller._id)).toBe(100);

    await stl.adminFailSettlement({ id: txn._id, reason: "Bank account closed", adminId: oid() });
    expect((await Transaction.findById(txn._id).lean()).status).toBe("Failed");
    expect(await sellerBalance(seller._id)).toBe(600);
    await expect(stl.adminCompleteSettlement({ id: txn._id, utr: "BANKUTR001", adminId: oid() })).rejects.toMatchObject({ statusCode: 409 });

    const txn2 = await stl.createSettlementForSeller(seller, settings, { dateKey: "20260107" });
    await expect(stl.adminCompleteSettlement({ id: txn2._id, utr: "x", adminId: oid() })).rejects.toMatchObject({ statusCode: 400 });
    await stl.adminCompleteSettlement({ id: txn2._id, utr: "BANKUTR002", adminId: oid() });
    const done = await Transaction.findById(txn2._id).lean();
    expect(done.status).toBe("Settled");
    expect(done.meta.utr).toBe("BANKUTR002");
    expect(await sellerBalance(seller._id)).toBe(100);
    const ledger = await LedgerEntry.find({ reference: txn2.reference }).lean();
    expect(ledger.map((l) => l.idempotencyKey).sort()).toEqual([`${txn2.reference}-PAID`, `${txn2.reference}-RESERVE`]);
  });

  test("provider webhook: signature check and processed → Settled", async () => {
    const adapter = await import("../app/services/payment/providers/razorpayx.adapter.js");
    const seller = await fundedSeller(500);
    const txn = await stl.createSettlementForSeller(seller, settings, { dateKey: "20260108" });
    await Transaction.updateOne({ _id: txn._id }, { $set: { "meta.payoutId": "pout_test_1", "meta.payoutStatus": "PROCESSING" } });

    const body = Buffer.from(JSON.stringify({
      event: "payout.processed",
      payload: { payout: { entity: { id: "pout_test_1", status: "processed", utr: "NEFTUTR123", amount: 40000, reference_id: txn.reference } } },
    }));
    const signature = crypto.createHmac("sha256", "test_webhook_secret").update(body).digest("hex");
    expect(adapter.verifyRazorpayXWebhookSignature(body, signature)).toBe(true);
    expect(adapter.verifyRazorpayXWebhookSignature(body, "bad")).toBe(false);

    // Wrong amount is ignored.
    const wrong = JSON.parse(body.toString());
    wrong.payload.payout.entity.amount = 1;
    expect((await stl.handlePayoutWebhookEvent(wrong)).ignored).toBe(true);

    await stl.handlePayoutWebhookEvent(JSON.parse(body.toString()));
    await stl.handlePayoutWebhookEvent(JSON.parse(body.toString())); // retry is a no-op
    const done = await Transaction.findById(txn._id).lean();
    expect(done.status).toBe("Settled");
    expect(done.meta.utr).toBe("NEFTUTR123");
    expect(await LedgerEntry.countDocuments({ reference: txn.reference, idempotencyKey: `${txn.reference}-PAID` })).toBe(1);
  });

  test("admin settlement list groups by status", async () => {
    const list = await stl.adminListSettlements({});
    expect(list.summary.COMPLETED.count).toBeGreaterThanOrEqual(2);
    expect(list.summary.FAILED.count).toBeGreaterThanOrEqual(1);
    expect(list.settings.timezone).toBe("Asia/Kolkata");
  });
});
