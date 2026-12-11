import axios from "axios";
import crypto from "crypto";

/**
 * RazorpayX Payouts (seller bank settlement). Follows the RazorpayX API:
 *   POST /v1/contacts       → contact for the seller
 *   POST /v1/fund_accounts  → the seller's bank account (account_type: bank_account)
 *   POST /v1/payouts        → the transfer, with the X-Payout-Idempotency header
 * Webhooks (payout.processed / payout.failed / payout.reversed / payout.rejected ...)
 * are signed with HMAC-SHA256 of the raw body using the webhook secret
 * (header X-Razorpay-Signature).
 *
 * Configuration (env):
 *   RAZORPAYX_KEY_ID / RAZORPAYX_KEY_SECRET  (fall back to RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)
 *   RAZORPAYX_ACCOUNT_NUMBER                 RazorpayX business account number (required)
 *   RAZORPAYX_WEBHOOK_SECRET                 webhook secret (required to accept webhooks)
 * Without the account number the provider is "not configured" and nothing is sent.
 */

const BASE_URL = "https://api.razorpay.com/v1";

function credentials() {
  const keyId = process.env.RAZORPAYX_KEY_ID || process.env.RAZORPAY_KEY_ID || "";
  const keySecret = process.env.RAZORPAYX_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET || "";
  const accountNumber = String(process.env.RAZORPAYX_ACCOUNT_NUMBER || "").trim();
  return { keyId, keySecret, accountNumber };
}

export function isRazorpayXConfigured() {
  const { keyId, keySecret, accountNumber } = credentials();
  return !!(keyId && keySecret && accountNumber);
}

function client() {
  const { keyId, keySecret } = credentials();
  return axios.create({
    baseURL: BASE_URL,
    timeout: 20000,
    auth: { username: keyId, password: keySecret },
    headers: { "Content-Type": "application/json" },
  });
}

/** Normalises an axios error: `retryable` = network / 5xx / 429 (safe to retry with the same idempotency key). */
function providerError(error, step) {
  const status = error?.response?.status || 0;
  const description =
    error?.response?.data?.error?.description || error?.message || "Payout provider error";
  const err = new Error(`${step}: ${description}`);
  err.providerStatus = status;
  err.retryable = !status || status >= 500 || status === 429;
  return err;
}

const clean = (value, max) => String(value || "").replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export async function createContact({ name, email, phone, referenceId }) {
  try {
    const { data } = await client().post("/contacts", {
      name: clean(name, 50) || "Seller",
      ...(email ? { email } : {}),
      ...(phone ? { contact: String(phone).replace(/\D/g, "").slice(-10) } : {}),
      type: "vendor",
      reference_id: String(referenceId || "").slice(0, 40),
    });
    return data.id;
  } catch (error) {
    throw providerError(error, "Create contact");
  }
}

export async function createBankFundAccount({ contactId, name, ifsc, accountNumber }) {
  try {
    const { data } = await client().post("/fund_accounts", {
      contact_id: contactId,
      account_type: "bank_account",
      bank_account: {
        name: clean(name, 120) || "Seller",
        ifsc: String(ifsc).toUpperCase(),
        account_number: String(accountNumber),
      },
    });
    return data.id;
  } catch (error) {
    throw providerError(error, "Create fund account");
  }
}

/**
 * Creates a payout. `idempotencyKey` must be the unique settlement id, so a
 * retry after a timeout returns the same payout instead of paying twice.
 */
export async function createPayout({ fundAccountId, amountPaise, referenceId, narration, idempotencyKey }) {
  const { accountNumber } = credentials();
  // IMPS up to ₹5,00,000, NEFT above.
  const mode = amountPaise <= 50000000 ? "IMPS" : "NEFT";
  try {
    const { data } = await client().post(
      "/payouts",
      {
        account_number: accountNumber,
        fund_account_id: fundAccountId,
        amount: amountPaise,
        currency: "INR",
        mode,
        purpose: "payout",
        queue_if_low_balance: true,
        reference_id: String(referenceId).slice(0, 40),
        narration: clean(narration, 30) || "Seller settlement",
      },
      { headers: { "X-Payout-Idempotency": String(idempotencyKey) } },
    );
    return data;
  } catch (error) {
    throw providerError(error, "Create payout");
  }
}

export async function fetchPayout(payoutId) {
  try {
    const { data } = await client().get(`/payouts/${encodeURIComponent(payoutId)}`);
    return data;
  } catch (error) {
    throw providerError(error, "Fetch payout");
  }
}

/** Verifies X-Razorpay-Signature against the raw request body. */
export function verifyRazorpayXWebhookSignature(rawBody, signature) {
  const secret = process.env.RAZORPAYX_WEBHOOK_SECRET || "";
  if (!secret || !signature || !rawBody) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(String(signature), "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
