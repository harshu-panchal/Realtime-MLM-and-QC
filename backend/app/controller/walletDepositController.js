import multer from "multer";
import handleResponse from "../utils/helper.js";
import {
  createDeposit,
  listOwnerDeposits,
  getOwnerDeposit,
  adminListDeposits,
  getDepositById,
  approveDeposit,
  rejectDeposit,
  readReceipt,
  publicDeposit,
} from "../services/walletDepositService.js";
import {
  adminListSettlements,
  adminSellerWalletBalances,
  setSellerBankVerified,
  adminCompleteSettlement,
  adminFailSettlement,
  adminRetrySettlement,
  runSellerSettlements,
  handlePayoutWebhookEvent,
} from "../services/sellerSettlementService.js";
import { verifyRazorpayXWebhookSignature } from "../services/payment/providers/razorpayx.adapter.js";

const OWNER_TYPE_BY_ROLE = {
  customer: "CUSTOMER",
  user: "CUSTOMER",
  seller: "SELLER",
  delivery: "DELIVERY_PARTNER",
};

const ownerOf = (req) => ({ ownerType: OWNER_TYPE_BY_ROLE[req.user?.role], ownerId: req.user?.id });

const fail = (res, error, fallback) => handleResponse(res, error.statusCode || 500, error.statusCode ? error.message : fallback);

function sendReceipt(res, { buffer, mimeType }) {
  res.setHeader("Content-Type", mimeType);
  res.setHeader("Content-Length", buffer.length);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", "inline");
  return res.end(buffer);
}

/* ---------- Customer / Seller / Delivery ---------- */

const receiptMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 10, fieldSize: 1024 },
}).single("receipt");

/** Receipt upload (field "receipt"); the file content is checked again in the service. */
export const depositReceiptUpload = (req, res, next) =>
  receiptMulter(req, res, (err) => {
    if (!err) return next();
    const message = err.code === "LIMIT_FILE_SIZE" ? "Receipt must be under 5 MB" : "Invalid receipt upload";
    return handleResponse(res, 400, message);
  });

export const submitWalletDeposit = async (req, res) => {
  try {
    const { ownerType, ownerId } = ownerOf(req);
    if (!ownerType) return handleResponse(res, 403, "Access denied");
    const deposit = await createDeposit({
      ownerType,
      ownerId,
      amount: req.body?.amount,
      utr: req.body?.utr,
      file: req.file,
    });
    return handleResponse(res, 201, "Deposit request submitted. Your wallet will be credited after admin verification.", publicDeposit(deposit));
  } catch (error) {
    console.error("Wallet deposit submit failed:", error.message);
    return fail(res, error, "Could not submit the deposit request");
  }
};

export const getMyWalletDeposits = async (req, res) => {
  try {
    const { ownerType, ownerId } = ownerOf(req);
    if (!ownerType) return handleResponse(res, 403, "Access denied");
    const data = await listOwnerDeposits({ ownerType, ownerId, page: req.query.page, limit: req.query.limit });
    return handleResponse(res, 200, "Deposits fetched", data);
  } catch (error) {
    return fail(res, error, "Could not load deposits");
  }
};

export const getMyWalletDepositReceipt = async (req, res) => {
  try {
    const { ownerType, ownerId } = ownerOf(req);
    if (!ownerType) return handleResponse(res, 403, "Access denied");
    const deposit = await getOwnerDeposit({ ownerType, ownerId, id: req.params.id });
    return sendReceipt(res, await readReceipt(deposit));
  } catch (error) {
    return fail(res, error, "Could not load the receipt");
  }
};

/* ---------- Admin: deposits ---------- */

export const adminGetWalletDeposits = async (req, res) => {
  try {
    const data = await adminListDeposits(req.query || {});
    return handleResponse(res, 200, "Deposits fetched", data);
  } catch (error) {
    return fail(res, error, "Could not load deposits");
  }
};

export const adminGetWalletDepositReceipt = async (req, res) => {
  try {
    const deposit = await getDepositById(req.params.id);
    return sendReceipt(res, await readReceipt(deposit));
  } catch (error) {
    return fail(res, error, "Could not load the receipt");
  }
};

export const adminApproveWalletDeposit = async (req, res) => {
  try {
    const deposit = await approveDeposit({ id: req.params.id, adminId: req.user?.id, note: req.body?.note });
    return handleResponse(res, 200, "Deposit approved and wallet credited", publicDeposit(deposit));
  } catch (error) {
    console.error("Wallet deposit approve failed:", error.message);
    return fail(res, error, "Could not approve the deposit");
  }
};

export const adminRejectWalletDeposit = async (req, res) => {
  try {
    const deposit = await rejectDeposit({ id: req.params.id, adminId: req.user?.id, note: req.body?.note });
    return handleResponse(res, 200, "Deposit rejected", publicDeposit(deposit));
  } catch (error) {
    return fail(res, error, "Could not reject the deposit");
  }
};

/* ---------- Admin: seller settlements ---------- */

export const adminGetSettlements = async (req, res) => {
  try {
    return handleResponse(res, 200, "Settlements fetched", await adminListSettlements(req.query || {}));
  } catch (error) {
    return fail(res, error, "Could not load settlements");
  }
};

export const adminGetSellerWalletBalances = async (req, res) => {
  try {
    return handleResponse(res, 200, "Seller wallets fetched", await adminSellerWalletBalances(req.query || {}));
  } catch (error) {
    return fail(res, error, "Could not load seller wallets");
  }
};

export const adminSetSellerBankVerified = async (req, res) => {
  try {
    const data = await setSellerBankVerified({ sellerId: req.params.sellerId, verified: req.body?.verified === true });
    return handleResponse(res, 200, data.verified ? "Bank account verified" : "Bank verification removed", data);
  } catch (error) {
    return fail(res, error, "Could not update bank verification");
  }
};

export const adminRunSettlementsNow = async (req, res) => {
  try {
    const data = await runSellerSettlements({ force: true, trigger: "admin" });
    return handleResponse(res, 200, `Settlement run finished: ${data.created} created`, data);
  } catch (error) {
    return fail(res, error, "Could not run settlements");
  }
};

export const adminCompleteSettlementManually = async (req, res) => {
  try {
    await adminCompleteSettlement({ id: req.params.id, utr: req.body?.utr, adminId: req.user?.id });
    return handleResponse(res, 200, "Settlement marked as paid");
  } catch (error) {
    return fail(res, error, "Could not update the settlement");
  }
};

export const adminFailSettlementManually = async (req, res) => {
  try {
    await adminFailSettlement({ id: req.params.id, reason: req.body?.reason, adminId: req.user?.id });
    return handleResponse(res, 200, "Settlement marked as failed. Amount returned to the seller wallet.");
  } catch (error) {
    return fail(res, error, "Could not update the settlement");
  }
};

export const adminRetrySettlementPayout = async (req, res) => {
  try {
    await adminRetrySettlement({ id: req.params.id });
    return handleResponse(res, 200, "Settlement sent to the payout provider again");
  } catch (error) {
    return fail(res, error, "Could not retry the settlement");
  }
};

/* ---------- RazorpayX payout webhook (raw body, signature verified) ---------- */

export const razorpayXPayoutWebhook = async (req, res) => {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : null;
    const signature = req.headers["x-razorpay-signature"];
    if (!rawBody || !verifyRazorpayXWebhookSignature(rawBody, signature)) {
      return res.status(400).json({ success: false, message: "Invalid signature" });
    }
    let event;
    try {
      event = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return res.status(400).json({ success: false, message: "Invalid payload" });
    }
    if (String(event?.event || "").startsWith("payout.")) {
      await handlePayoutWebhookEvent(event);
    }
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("RazorpayX webhook failed:", error.message);
    // 500 → RazorpayX retries the webhook; processing is idempotent.
    return res.status(500).json({ success: false });
  }
};
