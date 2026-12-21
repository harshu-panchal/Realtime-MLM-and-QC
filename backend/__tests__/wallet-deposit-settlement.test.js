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
}, 60000);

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
    expect(customer.walletBalance).toBe(210); // 10 + 250 - 50 weekly subscription (deducted automatically)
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

describe("customer weekly subscription (auto deduct)", () => {
  const FEE = 18;
  const SAT_NIGHT = Date.parse("2026-12-20T00:00:00+05:30"); // Saturday 19 Dec, 12:00 at night
  const MIN = 60 * 1000;
  const DAY = 24 * 60 * MIN;
  let job;
  let Notification;
  let phone = 9100000000;

  const RealDate = Date;
  const runAt = async (ms) => {
    // Freeze "now" for the job and the charge without touching the timers MongoDB needs.
    globalThis.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [ms])); }
      static now() { return ms; }
    };
    try { await job(); } finally { globalThis.Date = RealDate; }
  };
  const addCustomer = async (walletBalance, weeklySubscription) => {
    const _id = oid();
    await Customer.collection.insertOne({ _id, name: "Sub", phone: String(phone++), isActive: true, walletBalance, weeklySubscription, createdAt: new Date(), updatedAt: new Date() });
    return _id;
  };
  const read = (_id) => Customer.collection.findOne({ _id });
  const paidSub = (extra = {}) => ({ status: "active", amount: FEE, paidAt: new Date(SAT_NIGHT - 6 * DAY), expiresAt: new Date(SAT_NIGHT), lastNotificationSentAt: null, ...extra });
  const notes = (_id) => Notification.find({ userId: _id, type: "WEEKLY_RECHARGE_REQUIRED" }).sort({ createdAt: 1 }).lean();

  beforeAll(async () => {
    job = (await import("../app/jobs/customerWeeklySubscriptionJob.js")).default;
    Notification = (await import("../app/models/notification.js")).default;
    await Customer.collection.deleteMany({});
    await Setting.updateOne({}, { $set: { userWeeklySubscriptionFee: FEE } });
  });

  test("cutoff is Saturday night 12:00 India time", async () => {
    const { calculateNextSaturdayMidnight: next } = await import("../app/controller/customerAuthController.js");
    for (const t of ["2026-12-14T09:00:00+05:30", "2026-12-18T14:00:00+05:30", "2026-12-19T23:59:59+05:30", "2026-12-13T00:00:00+05:30"]) {
      expect(next(new Date(t)).getTime()).toBe(SAT_NIGHT);
    }
    expect(next(new Date(SAT_NIGHT)).getTime()).toBe(SAT_NIGHT + 7 * DAY);
  });

  test("approved add money deducts the fee once; a second deposit in the same week does not", async () => {
    const id = await addCustomer(0, { status: "none" });
    for (const [utr, expected] of [["WEEKAUTO01", 82], ["WEEKAUTO02", 182]]) {
      const d = await svc.createDeposit({ ownerType: "CUSTOMER", ownerId: id, amount: "100", utr, file: pngFile() });
      await svc.approveDeposit({ id: d._id, adminId: oid() });
      expect((await read(id)).walletBalance).toBe(expected);
    }
    expect((await read(id)).weeklySubscription.status).toBe("active");
  });

  test("a paid week wrongly marked 'due' is never charged again", async () => {
    const id = await addCustomer(100, { status: "due", amount: FEE, paidAt: new Date(), expiresAt: new Date(Date.now() + DAY) });
    const { chargeWeeklySubscriptionFromWallet } = await import("../app/controller/customerAuthController.js");
    await expect(chargeWeeklySubscriptionFromWallet(id)).rejects.toMatchObject({ statusCode: 409 });
    expect((await read(id)).walletBalance).toBe(100);
  });

  test("Saturday 12:01: charge, or ask for recharge when the wallet is empty", async () => {
    await Customer.collection.deleteMany({});
    const rich = await addCustomer(100, paidSub());
    const empty = await addCustomer(0, paidSub());
    const neverPaid = await addCustomer(500, { status: "none" });

    await runAt(SAT_NIGHT + 30 * 1000); // 12:00:30 → nothing yet
    expect((await read(rich)).walletBalance).toBe(100);
    expect(await notes(empty)).toHaveLength(0);

    await runAt(SAT_NIGHT + MIN); // 12:01
    await runAt(SAT_NIGHT + 2 * MIN); // next tick changes nothing
    const r = await read(rich);
    expect(r.walletBalance).toBe(82);
    expect(r.weeklySubscription.expiresAt.getTime()).toBe(SAT_NIGHT + 7 * DAY);
    expect(await notes(rich)).toHaveLength(0);

    const e = await read(empty);
    expect(e.walletBalance).toBe(0);
    expect(e.weeklySubscription.status).toBe("expired");
    const n = await notes(empty);
    expect(n).toHaveLength(1);
    expect(n[0].title).toBe("Add Your Recharge");
    expect(n[0].data.link).toMatch(/\/wallet$/);

    expect((await read(neverPaid)).walletBalance).toBe(500);

    await runAt(SAT_NIGHT + 7 * DAY + MIN); // next Saturday
    expect((await read(rich)).walletBalance).toBe(64);
    expect(await notes(empty)).toHaveLength(2);
  });

  test("missed Saturday night (scheduler stopped): charged later in the week, by the job or when the user opens the app", async () => {
    await Customer.collection.deleteMany({});
    const { renewCustomerWeeklySubscriptionIfDue } = await import("../app/jobs/customerWeeklySubscriptionJob.js");
    const { getCustomerProfile } = await import("../app/controller/customerAuthController.js");
    const byJob = await addCustomer(100, paidSub());
    const byApp = await addCustomer(100, paidSub());
    const empty = await addCustomer(0, paidSub());
    const other = await addCustomer(100, paidSub());

    await runAt(SAT_NIGHT + 2 * DAY); // Monday: the job runs again
    expect((await read(byJob)).walletBalance).toBe(82);
    await Customer.collection.updateOne({ _id: byJob }, { $set: { walletBalance: 100 } });

    // App opened while the job is still stopped.
    for (const id of [byApp, empty]) await Customer.collection.updateOne({ _id: id }, { $set: { "weeklySubscription.expiresAt": new Date(SAT_NIGHT) } });
    let body;
    const res = { status() { return this; }, json(b) { body = b; return this; } };
    await getCustomerProfile({ user: { id: String(byApp) } }, res);
    expect(body.result.walletBalance).toBe(82);
    expect(body.result.weeklySubscription.status).toBe("active");
    await getCustomerProfile({ user: { id: String(byApp) } }, res);
    expect(body.result.walletBalance).toBe(82); // once a week
    for (let i = 0; i < 2; i++) await renewCustomerWeeklySubscriptionIfDue(String(empty));
    expect(await notes(empty)).toHaveLength(1);
    expect((await notes(empty))[0].title).toBe("Add Your Recharge");
    expect((await read(other)).walletBalance).toBe(82); // charged by the Monday run above
    expect((await read(byJob)).walletBalance).toBe(100); // not charged twice
  });

  test("Friday/Saturday: low balance is warned, enough balance and fresh payers are left alone", async () => {
    await Customer.collection.deleteMany({});
    const week = SAT_NIGHT + 14 * DAY;
    const sub = paidSub({ expiresAt: new Date(week) });
    const low = await addCustomer(5, sub);
    const ok = await addCustomer(50, sub);
    await runAt(week - 3 * DAY);
    expect(await notes(low)).toHaveLength(0);
    await runAt(week - 10 * 60 * MIN);
    expect(await notes(low)).toHaveLength(1);
    expect(await notes(ok)).toHaveLength(0);
    expect((await read(low)).weeklySubscription.status).toBe("active");
    await runAt(week + MIN); // the 12:01 notification still goes out after the warning
    expect(await notes(low)).toHaveLength(2);
    expect((await read(ok)).walletBalance).toBe(32);
  });
});

describe("MLM income → reward wallet every Friday night", () => {
  const FRI_NIGHT = Date.parse("2026-12-19T00:00:00+05:30"); // Friday 18 Dec, 12:00 at night
  const MIN = 60 * 1000;
  const DAY = 24 * 60 * MIN;
  const RealDate = Date;
  const at = async (ms, fn) => {
    globalThis.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [ms])); }
      static now() { return ms; }
    };
    try { return await fn(); } finally { globalThis.Date = RealDate; }
  };

  test("week runs from Friday night 12:00 to Friday night 12:00 (India time)", async () => {
    const { getRewardWeekStart: start } = await import("../app/services/mlmService.js");
    expect(start(new Date(FRI_NIGHT)).getTime()).toBe(FRI_NIGHT);
    expect(start(new Date(FRI_NIGHT + 7 * DAY - 1)).getTime()).toBe(FRI_NIGHT);
    expect(start(new Date(FRI_NIGHT - 1)).getTime()).toBe(FRI_NIGHT - 7 * DAY);
  });

  test("Friday night pays the admin Total Payout (all downline IDs × 0.0002) every week, no pair income", async () => {
    const mlm = await import("../app/services/mlmService.js");
    const MlmTree = (await import("../app/models/mlmTree.js")).default;
    await Promise.all([MlmTree, Customer, Transaction].map((m) => m.collection.deleteMany({})));
    const ids = [oid(), oid(), oid()];
    const [top, left, right] = ids;
    for (const [i, _id] of ids.entries()) {
      await Customer.collection.insertOne({
        _id, name: "M", phone: `930000000${i}`, isActive: true, walletBalance: 0,
        rewardWalletBalance: i === 0 ? 0.0004 : 0,
        weeklySubscription: { status: "active", amount: 36, paidAt: new Date(FRI_NIGHT - DAY), expiresAt: new Date(FRI_NIGHT + DAY) },
      });
      await mlm.placeInTree({ entityId: _id, entityType: "User" });
    }
    // Two old credits that are already in the top user's reward wallet.
    for (const n of [1, 2]) await Transaction.create({ user: top, userModel: "User", type: "Bonus", amount: 0.0002, status: "Settled", reference: `old-${n}` });

    const credit = (ms) => at(ms, () => mlm.creditWeeklyRewardIncome({ now: new Date(ms) }));
    const reward = async (id) => (await Customer.collection.findOne({ _id: id })).rewardWalletBalance;
    const payout = async (id) => (await mlm.getPoolAndSectionsOverview()).sectionA.items.find((n) => String(n.entityId) === String(id));

    const admin = await payout(top);
    expect(admin.downlineGeneratedIds).toBeGreaterThan(2);
    expect(admin.totalPayout).toBeCloseTo(admin.downlineGeneratedIds * 0.0002, 8);

    // Payments form a pair, but nothing reaches the user during the week.
    for (const id of [left, right]) await mlm.processBinaryCommission({ entityId: id, entityType: "User", source: "User Weekly Subscription", amount: 7 });
    expect(await Transaction.countDocuments({ user: top })).toBe(2);
    await credit(FRI_NIGHT - 2 * DAY); // first run after the update: no payout before Friday
    await credit(FRI_NIGHT - MIN); // Friday 11:59 pm
    expect(await reward(top)).toBe(0.0004);

    await Promise.all([credit(FRI_NIGHT), credit(FRI_NIGHT)]);
    await credit(FRI_NIGHT + MIN);
    expect(await reward(top)).toBeCloseTo(0.0004 + admin.totalPayout, 8); // once, even when run in parallel
    expect(await reward(left)).toBeCloseTo((await payout(left)).totalPayout, 8);
    expect(await Transaction.countDocuments({ user: top })).toBe(3);

    // Renewals form new IDs. Next Friday pays old + new IDs together, once, even on a late run.
    const { chargeWeeklySubscriptionFromWallet } = await import("../app/controller/customerAuthController.js");
    const { getAdminFinanceSummary } = await import("../app/services/finance/walletService.js");
    await Setting.updateOne({}, { $set: { userWeeklySubscriptionFee: 36 } });
    const before = (await getAdminFinanceSummary()).userSubscriptionTotal;
    expect(before).toBe(108); // 3 × 36, not paid from the wallet
    const renew = async (id) => {
      await Customer.collection.updateOne({ _id: id }, { $set: { walletBalance: 100, "weeklySubscription.expiresAt": new Date(0) } });
      await chargeWeeklySubscriptionFromWallet(String(id));
    };
    await renew(left);
    expect((await getAdminFinanceSummary()).userSubscriptionTotal).toBe(144);
    const firstIds = (await payout(top)).downlineGeneratedIds;
    expect(firstIds).toBe(admin.downlineGeneratedIds + 10); // ₹36 / 3.60
    // Second renewal of the same user, a week later.
    await Transaction.collection.updateOne({ user: left, "meta.purpose": "weekly_subscription" }, { $set: { reference: "week-1", createdAt: new Date(Date.now() - 7 * DAY) } });
    await Customer.collection.updateOne({ _id: left }, { $set: { "weeklySubscription.paidAt": new Date(Date.now() - 7 * DAY) } });
    await renew(left);
    expect((await getAdminFinanceSummary()).userSubscriptionTotal).toBe(180);
    // An expired member's old IDs stay.
    await Customer.collection.updateMany({}, { $set: { "weeklySubscription.status": "expired" } });
    expect((await getAdminFinanceSummary()).userSubscriptionTotal).toBe(180);

    const more = await payout(top);
    expect(more.downlineGeneratedIds).toBe(admin.downlineGeneratedIds + 20);
    await credit(FRI_NIGHT + 3 * DAY);
    expect(await reward(top)).toBeCloseTo(0.0004 + admin.totalPayout, 8);
    await credit(FRI_NIGHT + 9 * DAY);
    await credit(FRI_NIGHT + 9 * DAY + MIN);
    expect(await reward(top)).toBeCloseTo(0.0004 + admin.totalPayout + more.totalPayout, 8);
  });

  test("the user's wallet numbers match the admin page; income recorded earlier is not lost", async () => {
    const mlm = await import("../app/services/mlmService.js");
    const { getCustomerUpgradeIncome } = await import("../app/controller/customerAuthController.js");
    const user = await Customer.collection.findOne({ phone: "9300000000" });
    await Transaction.deleteMany({ user: user._id });
    await Transaction.create({ user: user._id, userModel: "User", type: "Bonus", amount: 0.0002, status: "Settled", reference: "old-3" });
    await Customer.collection.updateOne({ _id: user._id }, { $set: { rewardWalletBalance: 0, pendingRewardIncome: 0.0002 } });

    let body;
    const res = { status() { return this; }, json(b) { body = b; return this; } };
    await getCustomerUpgradeIncome({ user: { id: String(user._id) } }, res);
    const admin = (await mlm.getPoolAndSectionsOverview()).sectionA.items.find((n) => String(n.entityId) === String(user._id));
    expect(body.result.upgradeIncome).toBe(admin.totalPayout);
    expect(body.result.downlineGeneratedIds).toBe(admin.downlineGeneratedIds);
    expect(body.result.weeklyIncome).toBeCloseTo(admin.totalPayout + 0.0002, 8);
    expect(body.result.rewardReceived).toBe(0);

    const ms = FRI_NIGHT + 21 * DAY;
    await at(ms, () => mlm.creditWeeklyRewardIncome({ userId: String(user._id), now: new Date(ms) }));
    const after = await Customer.collection.findOne({ _id: user._id });
    expect(after.rewardWalletBalance).toBeCloseTo(admin.totalPayout + 0.0002, 8);
    await getCustomerUpgradeIncome({ user: { id: String(user._id) } }, res);
    expect(body.result.rewardReceived).toBeCloseTo(after.rewardWalletBalance, 8);
    expect(after.pendingRewardIncome).toBe(0);
  });
});

describe("seller / rider daily subscription (only on a day with an order)", () => {
  const RealDate = Date;
  const DAY1 = Date.parse("2026-12-21T01:00:00+05:30"); // 1 at night: still the previous day in UTC
  const HOUR = 60 * 60 * 1000;
  let Order;
  let Delivery;
  let n = 0;

  // Only Date is frozen; the timers MongoDB needs keep running.
  const at = async (ms, fn) => {
    globalThis.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [ms])); }
      static now() { return ms; }
    };
    try { return await fn(); } finally { globalThis.Date = RealDate; }
  };
  const deliver = (ms, seller, deliveryBoy) => at(ms, async () => {
    n += 1;
    const orderId = `ORDSUB${n}`;
    const _id = oid();
    await Order.collection.insertOne({
      _id, orderId, customer: oid(), seller, deliveryBoy, items: [], status: "delivered", orderStatus: "delivered",
      paymentMode: "ONLINE", payment: { method: "online", status: "completed" }, financeFlags: {}, settlementStatus: {},
      pricing: { total: 100 }, paymentBreakdown: { grandTotal: 100, productSubtotal: 100 }, createdAt: new Date(), updatedAt: new Date(),
    });
    await settlementMod.applyDeliveredSettlement(await Order.findById(_id), orderId);
    await new Promise((r) => setTimeout(r, 400)); // seller fee runs in the background
  });
  const credit = (user, userModel) => Transaction.collection.insertOne({ user, userModel, type: "Wallet Deposit", amount: 100, status: "Settled", reference: `C-${user}`, createdAt: new Date() });
  const fees = (user, type) => Transaction.find({ user, type }).lean();
  const sellerRow = (_id) => Seller.collection.findOne({ _id });

  beforeAll(async () => {
    Order = (await import("../app/models/order.js")).default;
    Delivery = (await import("../app/models/delivery.js")).default;
    await Setting.updateOne({}, { $set: { sellerSubscriptionFee: 5, sellerSubscriptionValidityDays: 1, riderDailySubscriptionFee: 5, sellerMinWalletBalance: 0 } });
  });

  test("no order → nothing is deducted and the shop stays active", async () => {
    const { enforceSellerWalletStatus } = await import("../app/services/sellerCommissionService.js");
    const seller = await insertSeller();
    await credit(seller, "Seller");
    for (let d = 0; d < 3; d += 1) await at(DAY1 + d * 24 * HOUR, () => enforceSellerWalletStatus(seller));
    expect(await fees(seller, "Seller Subscription")).toHaveLength(0);
    expect(await sellerBalance(seller)).toBe(100);
    expect((await sellerRow(seller)).applicationStatus).toBe("approved");
  });

  test("first order of the day deducts once from seller and rider; next order day deducts again", async () => {
    const seller = await insertSeller();
    const rider = oid();
    await credit(seller, "Seller");
    await Delivery.collection.insertOne({ _id: rider, name: "R", phone: "9200000001" });
    const count = async () => [(await fees(seller, "Seller Subscription")).length, (await fees(rider, "Rider Platform Fee")).length];

    await deliver(DAY1, seller, rider);
    expect(await count()).toEqual([1, 1]);
    await deliver(DAY1 + 9 * HOUR, seller, rider); // 10 am, same India day
    await deliver(DAY1 + 22 * HOUR, seller, rider); // 11 pm, same India day
    expect(await count()).toEqual([1, 1]);
    await deliver(DAY1 + 23.5 * HOUR, seller, rider); // 00:30 next day
    expect(await count()).toEqual([2, 2]);
    await deliver(DAY1 + 100 * HOUR, seller, rider); // days without orders in between are free
    expect(await count()).toEqual([3, 3]);
    expect((await fees(seller, "Seller Subscription")).every((t) => t.amount === -5)).toBe(true);
    expect((await fees(rider, "Rider Platform Fee")).every((t) => t.amount === -5)).toBe(true);
  });

  test("a shop's own daily fee replaces the common fee (never both)", async () => {
    const seller = await insertSeller({ dailySubscriptionFee: 12 });
    await credit(seller, "Seller");
    await deliver(DAY1, seller);
    await deliver(DAY1 + 9 * HOUR, seller);
    const own = await fees(seller, "Seller Daily Subscription");
    expect(own).toHaveLength(1);
    expect(own[0].amount).toBe(-12);
    expect(await fees(seller, "Seller Subscription")).toHaveLength(0);
  });

  test("empty wallet on an order day: fee is recorded and the shop waits for a recharge", async () => {
    const seller = await insertSeller();
    await deliver(DAY1, seller);
    expect(await sellerBalance(seller)).toBeLessThan(0);
    expect((await sellerRow(seller)).walletSuspended).toBe(true);
    const d = await svc.createDeposit({ ownerType: "SELLER", ownerId: seller, amount: "500", utr: "SUBRECH001", file: pngFile() });
    await svc.approveDeposit({ id: d._id, adminId: oid() });
    expect((await sellerRow(seller)).applicationStatus).toBe("approved");
  });
});

describe("deleting a user, seller or rider", () => {
  test("deleting a user, seller or rider does not take their money (or IDs) out of the pool", async () => {
    const mlm = await import("../app/services/mlmService.js");
    const { getAdminFinanceSummary } = await import("../app/services/finance/walletService.js");
    const Delivery = (await import("../app/models/delivery.js")).default;
    const { deleteSellerById } = await import("../app/services/admin/sellerApplicationService.js");
    const { rejectDeliveryPartner } = await import("../app/controller/admin/deliveryController.js");
    const { deleteCustomerAccount } = await import("../app/controller/customerAuthController.js");
    const { chargeSellerOnboardingFeeFromWallet } = await import("../app/services/sellerCommissionService.js");

    // Seller paid from the wallet, an older shop paid without a wallet record, a rider paid from the wallet.
    const seller = await insertSeller({ onboardingPayment: { status: "due", amount: 360 } });
    await Transaction.create({ user: seller, userModel: "Seller", type: "Wallet Deposit", amount: 500, status: "Settled", reference: `dep-${seller}` });
    await chargeSellerOnboardingFeeFromWallet(seller);
    const oldShop = await insertSeller({ onboardingPayment: { status: "completed", amount: 100 } });
    const rider = oid();
    await Delivery.collection.insertOne({ _id: rider, name: "R", phone: "9811111199", onboardingPayment: { status: "completed", amount: 180 } });
    await Transaction.create({ user: rider, userModel: "Delivery", type: "Rider Onboarding Fee", amount: -180, status: "Settled", reference: `DLV-ONB-${rider}` });

    const user = { _id: oid() };
    await Customer.collection.insertOne({ _id: user._id, name: "Del", phone: "9399999999", isActive: true, walletBalance: 0,
      weeklySubscription: { status: "active", amount: 50, paidAt: new Date(), expiresAt: new Date(Date.now() + 86400000) } });
    await Transaction.create({ user: user._id, userModel: "User", type: "Wallet Payment", amount: -50, status: "Settled", reference: `sub-${user._id}`, meta: { purpose: "weekly_subscription" } });
    const totals = async () => {
      const s = await getAdminFinanceSummary();
      const o = await mlm.getPoolAndSectionsOverview();
      return [s.sellerOnboardingTotal, s.deliveryOnboardingTotal, s.userSubscriptionTotal, o.poolSummary.grandCombinedInflow];
    };
    const before = await totals();
    expect(before[0]).toBeGreaterThanOrEqual(460);
    expect(before[1]).toBeGreaterThanOrEqual(180);

    const res = { status() { return this; }, json() { return this; } };
    await deleteSellerById({ sellerId: seller });
    await deleteSellerById({ sellerId: oldShop });
    await rejectDeliveryPartner({ params: { id: String(rider) } }, res);
    await deleteCustomerAccount({ user: { id: String(user._id) } }, res);
    expect(await Delivery.exists({ _id: rider })).toBeNull();

    const after = await totals();
    expect(after[0]).toBe(before[0] - 100); // the older shop had no payment record (same as before this change)
    expect(after.slice(1, 3)).toEqual(before.slice(1, 3));
    expect(after[3]).toBeCloseTo(before[3] - 100, 6); // pool money (→ IDs): only the shop without a record left it
  });
});

describe("admin suspends a customer (same as sellers)", () => {
  test("suspended: logged out and login refused with the reason; revoke: back to normal", async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "test_jwt_secret";
    const jwt = (await import("jsonwebtoken")).default;
    const { verifyToken } = await import("../app/middleware/authMiddleware.js");
    const { suspendUser, revokeUserSuspension, getUsers } = await import("../app/controller/admin/userController.js");
    const otp = await import("../app/services/otpAuthService.js");
    const crypto = (await import("crypto")).default;

    const id = oid();
    await Customer.collection.insertOne({ _id: id, name: "Sus", phone: "9388888888", role: "user", isActive: true, walletBalance: 0, createdAt: new Date(), updatedAt: new Date() });
    const call = async (fn, req) => {
      let out = { code: 200 };
      const res = { status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } };
      await fn(req, res);
      return out;
    };
    const token = jwt.sign({ id: String(id), role: "customer" }, process.env.JWT_SECRET);
    const api = async () => {
      let passed = false;
      const res = await call((req, r) => verifyToken(req, r, () => { passed = true; }), { headers: { authorization: `Bearer ${token}` } });
      return passed ? "ok" : res;
    };
    expect(await api()).toBe("ok");

    expect((await call(suspendUser, { params: { id: String(id) }, body: { reason: "Fake orders" } })).code).toBe(200);
    expect((await call(suspendUser, { params: { id: String(id) }, body: {} })).code).toBe(409);
    const blocked = await api();
    expect(blocked.code).toBe(401);
    expect(blocked.body.message).toBe("Your account has been suspended by Admin. Reason: Fake orders");

    const list = await call(getUsers, { query: { limit: 200 } });
    expect(list.body.result.items.find((u) => u.id === String(id))).toMatchObject({ status: "suspended", suspensionReason: "Fake orders" });

    // Login with a correct OTP is refused with the reason.
    const phone = otp.normalizeAndValidatePhone("9388888888");
    const otpHash = crypto.createHmac("sha256", process.env.OTP_HASH_SECRET || process.env.JWT_SECRET).update(`${phone}:4321`).digest("hex");
    await Customer.collection.updateOne({ _id: id }, { $set: { phone, otpHash, otpExpiresAt: new Date(Date.now() + 5 * 60000), otpFailedAttempts: 0 } });
    await expect(otp.verifyCustomerOtpCode({ rawPhone: "9388888888", otp: "4321" }))
      .rejects.toMatchObject({ statusCode: 403, message: "Your account has been suspended by Admin. Reason: Fake orders" });

    expect((await call(revokeUserSuspension, { params: { id: String(id) } })).code).toBe(200);
    expect(await api()).toBe("ok");
    const after = await call(getUsers, { query: { limit: 200 } });
    expect(after.body.result.items.find((u) => u.id === String(id)).status).toBe("active");
    expect((await call(revokeUserSuspension, { params: { id: String(id) } })).code).toBe(409);
  });
});

describe("MLM capping per user (admin)", () => {
  test("a user's own capping applies only to that user; empty → the common capping again", async () => {
    const mlm = await import("../app/services/mlmService.js");
    const { getDailyCapSetting, updateDailyCapSetting } = await import("../app/controller/mlmController.js");
    const call = async (fn, body) => {
      let out;
      const res = { status() { return this; }, json(b) { out = b; return this; } };
      await fn({ body: body || {}, query: {} }, res);
      return out;
    };
    const [a, b] = await Promise.all(["9300000001", "9300000002"].map((p) => Customer.collection.findOne({ phone: p })));
    await call(updateDailyCapSetting, { userDailyCommissionCap: 25000 });

    // Only user A gets ₹0 capping.
    expect((await call(updateDailyCapSetting, { userId: String(a._id), userDailyCommissionCap: 0 })).result.dailyCommissionCap).toBe(0);
    const setting = (await call(getDailyCapSetting)).result;
    expect(setting.userDailyCommissionCap).toBe(25000);
    expect(setting.userCaps).toEqual({ [String(a._id)]: 0 });
    expect((await mlm.getUserCapStatus(a._id)).userDailyCap).toBe(0);
    expect((await mlm.getUserCapStatus(b._id)).userDailyCap).toBe(25000);

    // Friday payout: A gets nothing (capped), B gets the full Total Payout.
    const payout = async (id) => (await mlm.getPoolAndSectionsOverview()).sectionA.items.find((n) => String(n.entityId) === String(id)).totalPayout;
    const [beforeA, beforeB, payB] = [a.rewardWalletBalance || 0, b.rewardWalletBalance || 0, await payout(b._id)];
    await Customer.collection.updateMany({ _id: { $in: [a._id, b._id] } }, { $set: { pendingRewardIncome: 0, rewardPaidWeek: new Date(0) } });
    await mlm.creditWeeklyRewardIncome({ now: new Date(Date.parse("2027-03-06T00:05:00+05:30")) }); // a later week
    expect((await Customer.collection.findOne({ _id: a._id })).rewardWalletBalance).toBeCloseTo(beforeA, 8);
    expect((await Customer.collection.findOne({ _id: b._id })).rewardWalletBalance).toBeCloseTo(beforeB + payB, 8);

    // Changing the common capping does not touch A; clearing A brings A back to the common one.
    await call(updateDailyCapSetting, { userDailyCommissionCap: 500 });
    expect((await mlm.getUserCapStatus(a._id)).userDailyCap).toBe(0);
    expect((await mlm.getUserCapStatus(b._id)).userDailyCap).toBe(500);
    expect((await call(updateDailyCapSetting, { userId: String(a._id), userDailyCommissionCap: "" })).result.dailyCommissionCap).toBeNull();
    expect((await mlm.getUserCapStatus(a._id)).userDailyCap).toBe(500);
    expect((await call(getDailyCapSetting)).result.userCaps).toEqual({});
    expect((await call(updateDailyCapSetting, { userId: String(a._id), userDailyCommissionCap: -1 })).message).toMatch(/0 or more/);
  });
});
