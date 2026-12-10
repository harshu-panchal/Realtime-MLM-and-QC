/**
 * Edge cases for the wallet deposit / order wallet hold / settlement flow:
 * parallel requests, cancelled holds, admin shortcuts, withdrawal race and the full
 * delivery OTP → seller credit path. In-memory MongoDB only; never a real database.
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
let Setting;
let Seller;
let receiptDir;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(64)]);
const pngFile = () => ({ buffer: PNG, size: PNG.length, mimetype: "image/png", originalname: "r.png" });
const oid = () => new mongoose.Types.ObjectId();

async function insertSeller() {
  const _id = oid();
  await Seller.collection.insertOne({
    _id,
    name: "Edge Seller",
    shopName: "Edge Shop",
    phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`,
    email: "edge@example.test",
    isVerified: true,
    applicationStatus: "approved",
    isActive: true,
    paymentDetails: { accountHolderName: "Edge Seller", accountNumber: "123456789012", ifsc: "SBIN0001234" },
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return _id;
}

async function sellerBalance(sellerId) {
  const { getSellerWalletBalance } = await import("../app/services/sellerCommissionService.js");
  return getSellerWalletBalance(sellerId);
}

function mockRes() {
  return {
    statusCode: null,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

beforeAll(async () => {
  process.env.STORAGE_PROVIDER = "local";
  receiptDir = fs.mkdtempSync(path.join(os.tmpdir(), "wallet-edge-"));
  process.env.WALLET_RECEIPT_DIR = receiptDir;
  delete process.env.RAZORPAYX_ACCOUNT_NUMBER;
  process.env.WALLET_REDEMPTION_REDUCES_PAYABLE = "false";

  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  await mongoose.connect(replSet.getUri(), { dbName: "wallet_edge_test" });

  svc = await import("../app/services/walletDepositService.js");
  stl = await import("../app/services/sellerSettlementService.js");
  settlementMod = await import("../app/services/orderSettlement.js");
  Transaction = (await import("../app/models/transaction.js")).default;
  Setting = (await import("../app/models/setting.js")).default;
  Seller = (await import("../app/models/seller.js")).default;
  const WalletDeposit = (await import("../app/models/walletDeposit.js")).default;
  const LedgerEntry = (await import("../app/models/ledgerEntry.js")).default;
  await Promise.all([Transaction, LedgerEntry, WalletDeposit].map((m) => m.init()));
  await Setting.create({
    companyBankDetails: { accountHolderName: "Co", accountNumber: "999988887777", ifsc: "HDFC0000001", bankName: "HDFC", upiId: "", qrImage: "" },
    walletDepositMinAmount: 1,
    sellerMinWalletBalance: 0,
  });
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  if (replSet) await replSet.stop();
  if (receiptDir) fs.rmSync(receiptDir, { recursive: true, force: true });
}, 60000);

describe("deposits under pressure", () => {
  test("same UTR submitted at the same moment → only one is accepted", async () => {
    const results = await Promise.allSettled([
      svc.createDeposit({ ownerType: "SELLER", ownerId: oid(), amount: "100", utr: "SAMEUTR777", file: pngFile() }),
      svc.createDeposit({ ownerType: "CUSTOMER", ownerId: oid(), amount: "100", utr: "SAMEUTR777", file: pngFile() }),
      svc.createDeposit({ ownerType: "DELIVERY_PARTNER", ownerId: oid(), amount: "100", utr: "sameutr777", file: pngFile() }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results.filter((x) => x.status === "rejected")) expect(r.reason.statusCode).toBe(409);
  });

  test("bad UTR / amount are refused; max 5 pending per user", async () => {
    const owner = oid();
    await expect(svc.createDeposit({ ownerType: "SELLER", ownerId: owner, amount: "100", utr: "12", file: pngFile() })).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.createDeposit({ ownerType: "SELLER", ownerId: owner, amount: "abc", utr: "GOODUTR001", file: pngFile() })).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.createDeposit({ ownerType: "SELLER", ownerId: owner, amount: "100", utr: "GOODUTR001" })).rejects.toMatchObject({ statusCode: 400 });
    for (let i = 0; i < 5; i += 1) {
      await svc.createDeposit({ ownerType: "SELLER", ownerId: owner, amount: "100", utr: `LIMITUTR${i}0`, file: pngFile() });
    }
    await expect(svc.createDeposit({ ownerType: "SELLER", ownerId: owner, amount: "100", utr: "LIMITUTR99", file: pngFile() })).rejects.toMatchObject({ statusCode: 429 });
  });

  test("rider deposit approval adds to rider balance", async () => {
    const riderId = oid();
    const d = await svc.createDeposit({ ownerType: "DELIVERY_PARTNER", ownerId: riderId, amount: "300", utr: "RIDERDEP01", file: pngFile() });
    await svc.approveDeposit({ id: d._id, adminId: oid() });
    const rows = await Transaction.find({ user: riderId, userModel: "Delivery", status: "Settled" }).lean();
    expect(rows.reduce((a, t) => a + t.amount, 0)).toBe(300);
  });
});

describe("order wallet hold safety", () => {
  test("a cancelled (Failed) hold is never paid to the seller, even with OTP", async () => {
    const sellerId = await insertSeller();
    await Transaction.create({ user: sellerId, userModel: "Seller", type: "Order Payment", amount: 99, status: "Pending", reference: "SLR-WLT-ORDCANCEL1", meta: { walletHold: true } });
    // What order cancellation does:
    await Transaction.updateMany({ reference: "SLR-WLT-ORDCANCEL1", status: "Pending" }, { $set: { status: "Failed" } });
    expect(await settlementMod.releaseOrderWalletHold({ orderType: "delivery", otpValidatedAt: new Date() }, "ORDCANCEL1")).toBeNull();
    expect(await sellerBalance(sellerId)).toBe(0);
  });

  test("admin cannot settle a wallet hold or close an automatic settlement from the old screens", async () => {
    const admin = await import("../app/services/admin/walletAdminService.js");
    const sellerId = await insertSeller();
    const hold = await Transaction.create({ user: sellerId, userModel: "Seller", type: "Order Payment", amount: 50, status: "Pending", reference: "SLR-WLT-ORDADMIN1", meta: { walletHold: true } });
    expect(await admin.settleDeliveryTransactionById(hold._id)).toBeNull();
    expect((await Transaction.findById(hold._id).lean()).status).toBe("Pending");

    const stlRow = await Transaction.create({ user: sellerId, userModel: "Seller", type: "Withdrawal", amount: -10, status: "Processing", reference: "STL-EDGE-1", meta: { settlement: true } });
    await expect(admin.updateWithdrawalStatusById({ id: stlRow._id, status: "Settled" })).rejects.toMatchObject({ statusCode: 409 });
    expect((await Transaction.findById(stlRow._id).lean()).status).toBe("Processing");
  });
});

describe("seller withdrawal race", () => {
  test("two withdrawals at the same moment can never take more than the balance", async () => {
    const { requestWithdrawal } = await import("../app/controller/sellerController.js");
    const sellerId = await insertSeller();
    await Transaction.create({ user: sellerId, userModel: "Seller", type: "Wallet Deposit", amount: 1000, status: "Settled", reference: `EDGE-FUND-${sellerId}` });

    const call = () => {
      const res = mockRes();
      return requestWithdrawal({ user: { id: String(sellerId) }, body: { amount: 700, transferType: "bank_transfer" } }, res).then(() => res);
    };
    const [r1, r2] = await Promise.all([call(), call()]);
    const ok = [r1, r2].filter((r) => r.statusCode === 201);
    expect(ok.length).toBeLessThanOrEqual(1);
    expect(await sellerBalance(sellerId)).toBeGreaterThanOrEqual(0);

    // A normal single withdrawal still works afterwards.
    const res = mockRes();
    await requestWithdrawal({ user: { id: String(sellerId) }, body: { amount: 100, transferType: "bank_transfer" } }, res);
    expect(res.statusCode).toBe(201);
    expect(await sellerBalance(sellerId)).toBeGreaterThanOrEqual(0);
  });
});

describe("delivery OTP → seller gets wallet money", () => {
  let wf;
  let OrderOtp;
  let Order;

  beforeAll(async () => {
    wf = await import("../app/services/orderWorkflowService.js");
    OrderOtp = (await import("../app/models/orderOtp.js")).default;
    Order = (await import("../app/models/order.js")).default;
  });

  async function setupOrder(orderId, code) {
    const sellerId = await insertSeller();
    const riderId = oid();
    const _id = oid();
    await Order.collection.insertOne({
      _id,
      orderId,
      customer: oid(),
      seller: sellerId,
      deliveryBoy: riderId,
      orderType: "delivery",
      workflowVersion: 2,
      workflowStatus: "OUT_FOR_DELIVERY",
      status: "out_for_delivery",
      paymentMode: "DIRECT",
      pricing: { walletAmount: 120, total: 120 },
      items: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await Transaction.create({ user: sellerId, userModel: "Seller", order: _id, type: "Order Payment", amount: 120, status: "Pending", reference: `SLR-WLT-${orderId}`, meta: { walletHold: true } });
    await OrderOtp.create({ orderId, orderMongoId: _id, type: "delivery", codeHash: OrderOtp.hashCode(code), expiresAt: new Date(Date.now() + 10 * 60000), maxAttempts: 3, lastGeneratedAt: new Date() });
    return { sellerId, riderId };
  }

  test("wrong OTP 3 times locks it; seller money stays on hold", async () => {
    const { sellerId, riderId } = await setupOrder("ORDOTPWRONG1", "4321");
    for (let i = 0; i < 3; i += 1) {
      await expect(wf.verifyHandoffOtpAndDeliver(riderId, "ORDOTPWRONG1", "1111")).rejects.toMatchObject({ code: "OTP_MISMATCH" });
    }
    await expect(wf.verifyHandoffOtpAndDeliver(riderId, "ORDOTPWRONG1", "4321")).rejects.toMatchObject({ code: "MAX_ATTEMPTS_EXCEEDED" });
    expect(await sellerBalance(sellerId)).toBe(0);
    expect((await Order.collection.findOne({ orderId: "ORDOTPWRONG1" })).status).toBe("out_for_delivery");
  });

  test("correct OTP delivers and credits the seller once; same OTP cannot be reused", async () => {
    const { sellerId, riderId } = await setupOrder("ORDOTPOK1", "8642");
    await wf.verifyHandoffOtpAndDeliver(riderId, "ORDOTPOK1", "8642");
    const order = await Order.collection.findOne({ orderId: "ORDOTPOK1" });
    expect(order.status).toBe("delivered");
    expect(order.otpValidatedAt).toBeTruthy();
    expect(await sellerBalance(sellerId)).toBe(120);
    expect((await Transaction.findOne({ reference: "SLR-WLT-ORDOTPOK1" }).lean()).status).toBe("Settled");

    await expect(wf.verifyHandoffOtpAndDeliver(riderId, "ORDOTPOK1", "8642")).rejects.toBeTruthy();
    expect(await sellerBalance(sellerId)).toBe(120);
  });

  test("another rider cannot complete someone else's order", async () => {
    await setupOrder("ORDOTPOTHER1", "2468");
    await expect(wf.verifyHandoffOtpAndDeliver(oid(), "ORDOTPOTHER1", "2468")).rejects.toMatchObject({ statusCode: 404 });
  });
});
