/**
 * A seller's own rate card for their own drivers (Seller → Driver Settings),
 * and how long those drivers get priority before a booking goes to
 * independent drivers. The platform never pays this money out: it is what
 * the seller owes their own driver, settled outside the app. Follows the
 * same validate-then-audit pattern as services/logisticsConfig.js.
 */
const { getSettings } = require('../models/Settings');
const { AssignmentAuditLog } = require('../models/AssignmentAuditLog');
const { HttpError } = require('../utils/http');

const MAX_BASE_FEE = 10000;
const MAX_INCLUDED_KM = 100;
const MAX_PER_KM = 1000;

function decimal(value, label, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new HttpError(400, `${label} must be from 0 to ${max}`);
  return Math.round(n * 100) / 100;
}

function readRate(value, label) {
  const row = value ?? {};
  return {
    baseFee: decimal(row.baseFee ?? 0, `${label} base fee`, MAX_BASE_FEE),
    includedKm: decimal(row.includedKm ?? 0, `${label} included distance`, MAX_INCLUDED_KM),
    perKmAfter: decimal(row.perKmAfter ?? 0, `${label} rate per km after that`, MAX_PER_KM),
  };
}

function view(shop, settings) {
  const own = shop.driverPricing ?? {};
  return {
    pickup: own.pickup ?? { baseFee: 0, includedKm: 0, perKmAfter: 0 },
    delivery: own.delivery ?? { baseFee: 0, includedKm: 0, perKmAfter: 0 },
    priorityWaitMinutes: own.priorityWaitMinutes ?? null,
    // What applies right now if the seller has not set their own wait time.
    defaultPriorityWaitMinutes: settings.assignment.personalOfferMinutes,
    updatedAt: own.updatedAt ?? null,
  };
}

async function describe(shop) {
  return view(shop, await getSettings());
}

/** Saves the seller's own driver rate card and priority wait time. */
async function update(shop, input, actor) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Invalid request');
  const settings = await getSettings();
  const before = view(shop, settings);
  const next = { ...before };

  if (input.pickup !== undefined) next.pickup = readRate(input.pickup, 'Pickup');
  if (input.delivery !== undefined) next.delivery = readRate(input.delivery, 'Delivery');
  if (input.priorityWaitMinutes !== undefined) {
    if (input.priorityWaitMinutes === null) {
      next.priorityWaitMinutes = null;
    } else {
      const minutes = Number(input.priorityWaitMinutes);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) {
        throw new HttpError(400, 'Priority wait time must be from 1 to 240 minutes');
      }
      next.priorityWaitMinutes = minutes;
    }
  }

  const changes = Object.fromEntries(
    Object.keys(next)
      .filter((key) => key !== 'defaultPriorityWaitMinutes' && key !== 'updatedAt')
      .filter((key) => JSON.stringify(next[key]) !== JSON.stringify(before[key]))
      .map((key) => [key, { from: before[key], to: next[key] }]),
  );
  if (!Object.keys(changes).length) return view(shop, settings);

  shop.driverPricing = {
    pickup: next.pickup,
    delivery: next.delivery,
    priorityWaitMinutes: next.priorityWaitMinutes,
    updatedAt: new Date(),
  };
  await shop.save();
  await AssignmentAuditLog.create({ actor, action: 'seller_driver_pricing_updated', changes: { shop: String(shop._id), ...changes } });
  return view(shop, settings);
}

module.exports = { describe, update };
