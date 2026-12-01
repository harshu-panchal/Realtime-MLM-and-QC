const express = require('express');
const { getSettings } = require('../../models/Settings');
const { computeBill, driverPay } = require('../../services/billing');
const { readShop, hasPoint, hasRoadKey } = require('../../services/distance');
const { HttpError, text, parseWholeNumber } = require('../../utils/http');

const MAX_FEE = 10000;
const MAX_GST_RATE = 40;
const MAX_COMMISSION_RATE = 50;
const MAX_PER_KM = 1000;
const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
// The item total and trip length used in the examples.
const SAMPLE_SUBTOTAL = 200;
const SAMPLE_KM = 5;

const router = express.Router();

const rupees = (value, label) => parseWholeNumber(value, { label, min: 0, max: MAX_FEE });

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

async function respond(res) {
  const { billing: saved } = (await getSettings()).toObject();
  res.json({
    billing: saved,
    // False means distances are straight-line estimates.
    roadDistance: hasRoadKey(),
    example: {
      subtotal: SAMPLE_SUBTOTAL,
      km: SAMPLE_KM,
      bill: computeBill({ subtotal: SAMPLE_SUBTOTAL, billing: saved }),
      pickup: driverPay(saved, 'pickup', SAMPLE_KM),
      delivery: driverPay(saved, 'delivery', SAMPLE_KM),
    },
  });
}

router.get('/', (_req, res) => respond(res));

router.put('/', async (req, res) => {
  const body = req.body ?? {};
  const gst = body.gst ?? {};
  const driver = body.driver ?? {};
  const enabled = gst.enabled === true;
  const gstin = text(gst.gstin).toUpperCase();

  // GST may only be charged by a registered business, so its details are needed.
  if ((enabled || gstin) && !GSTIN_PATTERN.test(gstin)) {
    throw new HttpError(400, 'Enter a valid 15-character GSTIN');
  }
  const sac = text(gst.sac);
  if (!/^\d{4,8}$/.test(sac)) throw new HttpError(400, 'Enter the SAC code (4 to 8 digits)');

  const rates = {
    pickupPerKm: decimal(driver.pickupPerKm, 'Pickup rate per km', MAX_PER_KM, 2),
    deliveryPerKm: decimal(driver.deliveryPerKm, 'Delivery rate per km', MAX_PER_KM, 2),
  };
  const shop = readShop(body.shop);
  if ((rates.pickupPerKm || rates.deliveryPerKm) && !hasPoint(shop)) {
    throw new HttpError(400, 'Set your shop location to pay drivers per kilometre');
  }

  const settings = await getSettings();
  settings.billing = {
    platformFee: rupees(body.platformFee, 'Platform fee'),
    pickupFee: rupees(body.pickupFee ?? settings.billing?.pickupFee ?? 0, 'Pickup fee'),
    deliveryFee: rupees(body.deliveryFee, 'Delivery fee'),
    freeDeliveryAbove: parseWholeNumber(body.freeDeliveryAbove, {
      label: 'Free delivery value',
      min: 0,
      max: 100000,
    }),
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
    driver: {
      ...rates,
      commissionRate: percent(driver.commissionRate, 'Driver commission', MAX_COMMISSION_RATE),
    },
    shop,
  };
  await settings.save();
  await respond(res);
});

module.exports = router;
