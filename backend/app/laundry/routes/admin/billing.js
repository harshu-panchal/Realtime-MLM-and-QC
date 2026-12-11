import express from 'express';
import { getSettings } from '../../models/Settings.js';
import { computeBill, driverPay } from '../../services/billing.js';
import { readShop, hasPoint, hasRoadKey } from '../../services/distance.js';
import { HttpError, text } from '../../utils/http.js';
import * as __billing from '../../services/billing.js';

const MAX_GST_RATE = 40;
const MAX_COMMISSION_RATE = 50;
const MAX_SELLER_COMMISSION_RATE = 100;
const MAX_PER_KM = 1000;
const MAX_BASE_FEE = 10000;
const MAX_INCLUDED_KM = 100;
const MAX_THRESHOLD = 10_000_000;
const MAX_PAYOUT_COOLDOWN_DAYS = 365;
const MAX_DRIVER_ONBOARDING_FEE = 100_000;
const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
// The item total and trip length used in the examples.
const SAMPLE_SUBTOTAL = 200;
const SAMPLE_KM = 5;

const router = express.Router();

/** A percentage with up to two decimals. */
function percent(value, label, max) {
  const raw = text(value);
  const number = Number(raw);
  if (!raw || !Number.isFinite(number) || number < 0 || number > max) {
    throw new HttpError(400, `${label} must be between 0 and ${max}%`);
  }
  return Math.round(number * 100) / 100;
}

/** A number from 0 to `max`, kept to `places` decimals. */
function decimal(value, label, max, places) {
  const raw = String(value ?? '').trim();
  const number = Number(raw);
  if (!raw || !Number.isFinite(number) || number < 0 || number > max) {
    throw new HttpError(400, `${label} must be between 0 and ${max}`);
  }
  return Math.round(number * 10 ** places) / 10 ** places;
}

function words(value, label, { max, required }) {
  const result = text(value);
  if (required && !result) throw new HttpError(400, `Enter the ${label}`);
  if (result.length > max) throw new HttpError(400, `The ${label} is too long`);
  return result;
}

/** A {baseFee, includedKm, perKmAfter} rate card, validated field by field. */
function tieredRate(value, label) {
  const row = value ?? {};
  return {
    baseFee: decimal(row.baseFee ?? 0, `${label} base fee`, MAX_BASE_FEE, 2),
    includedKm: decimal(row.includedKm ?? 0, `${label} included distance`, MAX_INCLUDED_KM, 2),
    perKmAfter: decimal(row.perKmAfter ?? 0, `${label} rate per km after that`, MAX_PER_KM, 2),
  };
}

async function respond(res) {
  const { billing: saved, shopCommissionRate, assignment } = (await getSettings()).toObject();
  const billing = {
    ...saved,
    platformFee: 0,
    pickupFee: 0,
    deliveryFee: 0,
    freeDeliveryAbove: 0,
  };
  res.json({
    billing,
    shopCommissionRate: shopCommissionRate ?? 10,
    commissionSettlementThreshold: assignment?.commissionSettlementThreshold ?? 0,
    payoutRequestCooldownDays: assignment?.payoutRequestCooldownDays ?? 0,
    driverOnboardingFee: assignment?.driverOnboardingFee ?? 0,
    // False means distances are straight-line estimates.
    roadDistance: hasRoadKey(),
    example: {
      subtotal: SAMPLE_SUBTOTAL,
      km: SAMPLE_KM,
      bill: computeBill({ subtotal: SAMPLE_SUBTOTAL, billing }),
      pickup: driverPay(billing, 'pickup', SAMPLE_KM),
      delivery: driverPay(billing, 'delivery', SAMPLE_KM),
      customerPickupFee: __billing.tieredFee(billing.customerFee.pickup, SAMPLE_KM),
      customerDeliveryFee: __billing.tieredFee(billing.customerFee.delivery, SAMPLE_KM),
    },
  });
}

router.get('/', (_req, res) => respond(res));

router.put('/', async (req, res) => {
  const body = req.body ?? {};
  const gst = body.gst ?? {};
  const driverPayout = body.driverPayout ?? {};
  const customerFee = body.customerFee ?? {};
  const enabled = gst.enabled === true;
  const gstin = text(gst.gstin).toUpperCase();

  // GST may only be charged by a registered business, so its details are needed.
  if ((enabled || gstin) && !GSTIN_PATTERN.test(gstin)) {
    throw new HttpError(400, 'Enter a valid 15-character GSTIN');
  }
  const sac = text(gst.sac);
  if (!/^\d{4,8}$/.test(sac)) throw new HttpError(400, 'Enter the SAC code (4 to 8 digits)');

  const payout = {
    pickup: tieredRate(driverPayout.pickup, 'Pickup driver payout'),
    delivery: tieredRate(driverPayout.delivery, 'Delivery driver payout'),
  };
  const fee = {
    pickup: tieredRate(customerFee.pickup, 'Customer pickup fee'),
    delivery: tieredRate(customerFee.delivery, 'Customer delivery fee'),
  };
  const shop = readShop(body.shop);
  const paysByDistance = [payout.pickup, payout.delivery].some((r) => r.baseFee || r.perKmAfter);
  if (paysByDistance && !hasPoint(shop)) {
    throw new HttpError(400, 'Set your shop location to pay drivers per kilometre');
  }

  const settings = await getSettings();
  if (body.shopCommissionRate !== undefined) {
    settings.shopCommissionRate = percent(body.shopCommissionRate, 'Seller commission', MAX_SELLER_COMMISSION_RATE);
  }
  if (body.commissionSettlementThreshold !== undefined) {
    settings.assignment.commissionSettlementThreshold = decimal(
      body.commissionSettlementThreshold,
      'Commission settlement threshold',
      MAX_THRESHOLD,
      2,
    );
  }
  if (body.payoutRequestCooldownDays !== undefined) {
    settings.assignment.payoutRequestCooldownDays = decimal(
      body.payoutRequestCooldownDays,
      'Payout request cooldown',
      MAX_PAYOUT_COOLDOWN_DAYS,
      0,
    );
  }
  if (body.driverOnboardingFee !== undefined) {
    settings.assignment.driverOnboardingFee = decimal(
      body.driverOnboardingFee,
      'Driver onboarding fee',
      MAX_DRIVER_ONBOARDING_FEE,
      2,
    );
  }
  settings.billing = {
    platformFee: 0,
    pickupFee: 0,
    deliveryFee: 0,
    freeDeliveryAbove: 0,
    gst: {
      enabled,
      serviceRate: percent(gst.serviceRate, 'GST on services', MAX_GST_RATE),
      feeRate: percent(gst.feeRate, 'GST on fees and commission', MAX_GST_RATE),
      sac,
      gstin,
      legalName: words(gst.legalName, 'registered business name', { max: 100, required: enabled }),
      address: words(gst.address, 'registered address', { max: 200, required: enabled }),
      state: words(gst.state, 'state', { max: 50, required: enabled }),
    },
    // Kept only so old zone overrides and legacy jobs still read a value; new
    // pay is worked out from driverPayout below.
    driver: {
      pickupPerKm: payout.pickup.perKmAfter,
      deliveryPerKm: payout.delivery.perKmAfter,
      commissionRate: percent(
        body.driverCommissionRate ?? driverPayout.commissionRate ?? body.driver?.commissionRate,
        'Driver commission',
        MAX_COMMISSION_RATE,
      ),
    },
    driverPayout: payout,
    customerFee: fee,
    shop,
  };
  await settings.save();
  await respond(res);
});

export default router;
