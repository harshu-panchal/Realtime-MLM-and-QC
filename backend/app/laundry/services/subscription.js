/**
 * Weekly subscription plan for laundry customers — the same plan and fee
 * (Setting.userWeeklySubscriptionFee) already used by the quick/e-com customer
 * app, reapplied here instead of a separate laundry setting.
 */
import crypto from 'node:crypto';
import Setting from '../../models/setting.js';
import { Customer } from '../models/Customer.js';
import { moveMoney } from './wallet.js';
import * as razorpay from './razorpay.js';
import { HttpError } from '../utils/http.js';

/** Next Saturday 12:00 PM cutoff (today 12:00 PM if it's Saturday before noon). */
function calculateNextSaturdayNoon() {
  const now = new Date();
  const result = new Date(now);
  const day = now.getDay();
  let daysUntilSat = (6 - day + 7) % 7;
  if (day === 6 && now.getHours() >= 12) daysUntilSat = 7;
  result.setDate(now.getDate() + daysUntilSat);
  result.setHours(12, 0, 0, 0);
  return result;
}

async function currentFee() {
  const setting = await Setting.findOne().lean();
  return Number(setting?.userWeeklySubscriptionFee ?? 0);
}

async function getStatus(customer) {
  const fresh = await Customer.findById(customer._id).select('weeklySubscription').lean();
  const fee = await currentFee();
  const sub = fresh?.weeklySubscription || { status: 'none' };
  const isExpired = sub.expiresAt && new Date(sub.expiresAt) < new Date();
  return {
    status: isExpired ? 'expired' : (sub.status || 'none'),
    amount: sub.amount || fee,
    currentFee: fee,
    expiresAt: sub.expiresAt,
    paidAt: sub.paidAt,
    nextSaturdayCutoff: calculateNextSaturdayNoon(),
  };
}

/** Starts a Razorpay order for the subscription fee. */
async function createOrder(customer) {
  const fee = await currentFee();
  if (fee <= 0) return { exempt: true, amount: 0 };

  const receipt = `LSUB_${Date.now()}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const gatewayOrderId = razorpay.isConfigured()
    ? await razorpay.createGatewayOrder(fee, receipt)
    : receipt;

  return {
    razorpayOrderId: gatewayOrderId,
    amount: fee,
    currency: 'INR',
    keyId: razorpay.keyId(),
    merchantOrderId: receipt,
    nextSaturdayCutoff: calculateNextSaturdayNoon(),
  };
}

/** Verifies the Razorpay callback and activates the subscription. */
async function verifyPayment(customer, body) {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = body || {};
  if (!orderId || !paymentId || !signature) {
    throw new HttpError(400, 'Payment verification parameters missing');
  }
  if (!razorpay.isSigned(orderId, paymentId, signature)) {
    throw new HttpError(400, 'Invalid payment signature');
  }

  const alreadyUsed = await Customer.findOne({ 'weeklySubscription.razorpayPaymentId': paymentId }).select('_id').lean();
  if (alreadyUsed && String(alreadyUsed._id) !== String(customer._id)) {
    throw new HttpError(400, 'This payment has already been used');
  }

  const fee = await currentFee();
  const expiresAt = calculateNextSaturdayNoon();

  const updated = await Customer.findByIdAndUpdate(
    customer._id,
    {
      $set: {
        weeklySubscription: {
          status: 'active',
          amount: fee,
          paidAt: new Date(),
          expiresAt,
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId,
          lastNotificationSentAt: null,
        },
      },
    },
    { new: true },
  );

  return { verified: true, amount: fee, expiresAt, customer: updated };
}

/** Pays the weekly fee straight from the laundry wallet. */
async function payFromWallet(customer) {
  const fee = await currentFee();
  if (fee <= 0) return { exempt: true, amount: 0 };

  const existing = await Customer.findById(customer._id).select('weeklySubscription walletBalance').lean();
  if (!existing) throw new HttpError(404, 'Customer not found');

  const now = new Date();
  const sub = existing.weeklySubscription || {};
  if (sub.status === 'active' && sub.expiresAt && new Date(sub.expiresAt) > now) {
    throw new HttpError(409, `Your weekly subscription is already active until ${new Date(sub.expiresAt).toLocaleString('en-IN')}`);
  }

  const expiresAt = calculateNextSaturdayNoon();

  await moveMoney(customer._id, {
    type: 'spent',
    title: 'Weekly subscription',
    detail: 'Weekly subscription paid from wallet',
    amount: -fee,
  });

  const updated = await Customer.findByIdAndUpdate(
    customer._id,
    {
      $set: {
        weeklySubscription: {
          status: 'active',
          amount: fee,
          paidAt: now,
          expiresAt,
          lastNotificationSentAt: null,
        },
      },
    },
    { new: true },
  );

  return { amount: fee, expiresAt, customer: updated };
}

/** Throws unless the customer's weekly subscription is currently active. No-op when the fee is 0 (feature off). */
async function assertActive(customerId) {
  const setting = await Setting.findOne().lean();
  // Admin testing toggle: off skips the gate entirely, regardless of the fee.
  if (setting?.laundrySubscriptionEnforced === false) return;

  const fee = Number(setting?.userWeeklySubscriptionFee ?? 0);
  if (fee <= 0) return;

  const fresh = await Customer.findById(customerId).select('weeklySubscription').lean();
  const sub = fresh?.weeklySubscription || {};
  const isActive = sub.status === 'active' && sub.expiresAt && new Date(sub.expiresAt) > new Date();
  if (!isActive) {
    throw new HttpError(402, `Pay your weekly subscription (₹${fee}) to book an order.`);
  }
}

export { calculateNextSaturdayNoon, getStatus, createOrder, verifyPayment, payFromWallet, assertActive };
