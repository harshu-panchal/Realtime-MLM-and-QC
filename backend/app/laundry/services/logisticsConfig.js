/**
 * Who decides how clothes travel. The admin sets what the platform offers and the
 * default fees (Admin → Laundry Logistics Settings); each seller chooses within
 * that (Seller → Settings → Pickup & Delivery Preferences). Every change is
 * validated here and written to the audit log.
 */
import mongoose from 'mongoose';
import { getSettings } from '../models/Settings.js';
import { AssignmentAuditLog } from '../models/AssignmentAuditLog.js';
import { activeZones } from './zones.js';
import * as L from './logistics.js';
import { HttpError, text } from '../utils/http.js';

// ---------------------------------------------------------------- admin

const FLAGS = [
  ['selfDropOffEnabled', 'Customer self drop-off'],
  ['sellerPickupEnabled', 'Seller pickup'],
  ['selfCollectionEnabled', 'Customer self collection'],
  ['sellerDeliveryEnabled', 'Seller return delivery'],
  ['sellerZoneOverride', 'Sellers may serve zones beyond their own'],
  ['customerChangesEnabled', 'Customers may change their pickup or return method'],
  ['returnChangeAfterHandover', 'Allow return changes after the clothes reach the shop (with seller approval)'],
  ['pickupChargesEnabled', 'Charge customers a pickup fee (Billing → customer pickup rate)'],
  ['returnChargesEnabled', 'Charge customers a delivery fee (Billing → customer delivery rate)'],
];

const NUMBERS = [
  ['minLeadMinutes', 'Minimum booking lead time (minutes)', 0, 1440],
  ['bookingDaysAhead', 'Days ahead a pickup or drop-off can be booked', 1, 14],
  ['dropOffReminderMinutes', 'Remind the customer before a drop-off (minutes)', 0, 1440],
  ['dropOffGraceMinutes', 'Mark a drop-off missed this long after its slot (minutes)', 0, 2880],
  ['collectionReminderHours', 'Remind the customer to collect after (hours)', 1, 720],
  ['uncollectedDays', 'Flag an order uncollected after (days)', 1, 90],
  ['maxChangesPerOrder', 'Most method changes per booking', 0, 20],
];

// Customer booking charges are disabled; commission is deducted from the seller.
const FEES = [];
const MAX_FEE = 10000;

function describeAdmin(settings) {
  const rules = settings.logistics;
  return {
    values: {
      ...Object.fromEntries([...FLAGS, ...NUMBERS].map(([key]) => [key, rules[key]])),
    },
    fields: {
      flags: FLAGS.map(([key, label]) => ({ key, label })),
      numbers: NUMBERS.map(([key, label, min, max]) => ({ key, label, min, max })),
      fees: [],
    },
    note: '',
  };
}

const readAdmin = async () => describeAdmin(await getSettings());

/** Checks an admin change and returns only what differs. */
function validateAdmin(input, settings) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Invalid request');
  const current = describeAdmin(settings).values;
  const next = {};
  for (const [key, value] of Object.entries(input)) {
    const flag = FLAGS.find(([k]) => k === key);
    const number = NUMBERS.find(([k]) => k === key);
    const fee = FEES.find(([k]) => k === key);
    if (flag) {
      if (typeof value !== 'boolean') throw new HttpError(400, `${flag[1]} must be on or off`);
      next[key] = value;
    } else if (number || fee) {
      const [, label, min = 0, max = MAX_FEE] = number ?? fee;
      const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
      const ok = typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max && (fee || Number.isInteger(n));
      if (!ok) throw new HttpError(400, `${label} must be ${fee ? 'an amount' : 'a whole number'} from ${min} to ${max}`);
      next[key] = fee ? Math.round(n * 100) / 100 : n;
    } else {
      throw new HttpError(400, `Unknown setting: ${key}`);
    }
  }
  const merged = { ...current, ...next };
  if (!merged.selfDropOffEnabled && !merged.sellerPickupEnabled) {
    throw new HttpError(400, 'Keep at least one way for clothes to reach the shop switched on');
  }
  if (!merged.selfCollectionEnabled && !merged.sellerDeliveryEnabled) {
    throw new HttpError(400, 'Keep at least one way for clothes to go back switched on');
  }
  return Object.fromEntries(Object.entries(next).filter(([key, value]) => current[key] !== value));
}

async function updateAdmin(input, actor) {
  const settings = await getSettings();
  const before = describeAdmin(settings).values;
  const changed = validateAdmin(input, settings);
  if (!Object.keys(changed).length) return describeAdmin(settings);
  for (const [key, value] of Object.entries(changed)) {
    if (FEES.some(([k]) => k === key)) settings.billing[key] = value;
    else settings.logistics[key] = value;
  }
  // Out of scope here: a seller's own override of the platform's customer
  // fee. The seller-configurable rates are their own driver pay (Seller →
  // Driver Settings), not a second customer-facing fee.
  settings.logistics.sellerFeeOverride = false;
  settings.billing.platformFee = 0;
  settings.billing.pickupFee = 0;
  settings.billing.deliveryFee = 0;
  settings.billing.freeDeliveryAbove = 0;
  await settings.save();
  await AssignmentAuditLog.create({
    actor,
    action: 'logistics_updated',
    changes: Object.fromEntries(Object.entries(changed).map(([key, to]) => [key, { from: before[key], to }])),
  });
  return describeAdmin(settings);
}

async function adminAudit(limit = 50) {
  const rows = await AssignmentAuditLog.find({ action: { $in: ['logistics_updated', 'seller_logistics_updated'] } })
    .sort({ createdAt: -1 })
    .limit(limit);
  return rows.map((r) => ({ id: r.id, actor: r.actor, action: r.action, changes: r.changes, at: r.createdAt }));
}

// ---------------------------------------------------------------- seller

const SELLER_FLAGS = [
  ['selfDropOff', 'selfDropOffEnabled', 'Customer self drop-off'],
  ['sellerPickup', 'sellerPickupEnabled', 'Seller pickup'],
  ['selfCollection', 'selfCollectionEnabled', 'Customer self collection'],
  ['sellerDelivery', 'sellerDeliveryEnabled', 'Seller delivery'],
];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The seller's preferences with what the admin allows and what the shop's details permit. */
async function describeSeller(shop, settings, zones) {
  settings = settings ?? (await getSettings());
  zones = zones ?? (await activeZones());
  const own = shop.logistics ?? {};
  const rules = settings.logistics;
  const options = L.optionsFor(settings, shop, zones);
  const zone = L.shopZone(zones, shop);
  return {
    values: {
      selfDropOff: own.selfDropOff !== false,
      sellerPickup: own.sellerPickup !== false,
      selfCollection: own.selfCollection !== false,
      sellerDelivery: own.sellerDelivery !== false,
      hours: (own.hours ?? []).map(({ day, closed, open, close }) => ({ day, closed, open, close })),
      dropOffSlots: [...(own.dropOffSlots ?? [])],
      collectionSlots: [...(own.collectionSlots ?? [])],
      pickupZones: (own.pickupZones ?? []).map(String),
      deliveryZones: (own.deliveryZones ?? []).map(String),
      pickupFee: own.pickupFee ?? null,
      returnFee: own.returnFee ?? null,
      pickupPrepMinutes: own.pickupPrepMinutes ?? 0,
      returnPrepMinutes: own.returnPrepMinutes ?? 0,
      collectionInstructions: own.collectionInstructions ?? '',
    },
    // What each option does for customers now, and why not.
    effective: Object.fromEntries(Object.entries(options).map(([k, v]) => [k, v])),
    allowed: {
      selfDropOff: rules.selfDropOffEnabled,
      sellerPickup: rules.sellerPickupEnabled,
      selfCollection: rules.selfCollectionEnabled,
      sellerDelivery: rules.sellerDeliveryEnabled,
      ownFees: false,
      extraZones: rules.sellerZoneOverride,
    },
    platform: {
      pickupFee: settings.billing.customerFee.pickup,
      deliveryFee: settings.billing.customerFee.delivery,
      pickupChargesEnabled: rules.pickupChargesEnabled,
      returnChargesEnabled: rules.returnChargesEnabled,
    },
    shop: {
      name: shop.name,
      address: shop.address,
      location: shop.location ? { lat: shop.location.lat, lng: shop.location.lng } : null,
      zone: zone ? { id: zone.id, name: zone.name } : null,
      addressValid: L.hasShopAddress(shop),
    },
    slots: settings.slots.map(({ id, label, start, end, open }) => ({ id, label, start, end, open })),
    zones: zones.map((z) => ({ id: z.id, name: z.name, own: String(z._id) === String(zone?._id) })),
    updatedAt: own.updatedAt ?? null,
  };
}

function readBool(value, label) {
  if (typeof value !== 'boolean') throw new HttpError(400, `${label} must be on or off`);
  return value;
}

function readHours(value) {
  if (!Array.isArray(value) || value.length > 7) throw new HttpError(400, 'Opening hours are not valid');
  const days = new Set();
  return value.map((row) => {
    const day = Number(row?.day);
    if (!Number.isInteger(day) || day < 0 || day > 6 || days.has(day)) throw new HttpError(400, 'Each day can be listed once');
    days.add(day);
    const closed = Boolean(row?.closed);
    const open = text(row?.open) || '09:00';
    const close = text(row?.close) || '21:00';
    if (!closed && (!TIME.test(open) || !TIME.test(close) || open >= close)) {
      throw new HttpError(400, 'Opening must be before closing, as HH:MM');
    }
    return { day, closed, open, close };
  });
}

function readSlotIds(value, settings, label) {
  if (!Array.isArray(value)) throw new HttpError(400, `${label} are not valid`);
  const known = new Set(settings.slots.map((s) => s.id));
  const ids = [...new Set(value.map(text))];
  if (ids.some((id) => !known.has(id))) throw new HttpError(400, `${label} must be platform time slots`);
  return ids;
}

function readZoneIds(value, zones, label) {
  if (!Array.isArray(value)) throw new HttpError(400, `${label} are not valid`);
  const known = new Set(zones.map((z) => z.id));
  const ids = [...new Set(value.map(text))];
  if (ids.some((id) => !mongoose.isValidObjectId(id) || !known.has(id))) throw new HttpError(400, `${label} must be active zones`);
  return ids;
}

function readFee(value, label) {
  if (value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > MAX_FEE) throw new HttpError(400, `${label} must be from ₹0 to ₹${MAX_FEE}, or empty for the platform fee`);
  return Math.round(n * 100) / 100;
}

function readMinutes(value, label) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 2880) throw new HttpError(400, `${label} must be whole minutes from 0 to 2880`);
  return n;
}

/**
 * Saves a seller's preferences. A seller cannot switch on what the admin has
 * switched off, needs an address for self-service options and a zone for driver
 * options, and must leave customers one way in and one way back.
 */
async function updateSeller(shop, input, actor) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Invalid request');
  const [settings, zones] = await Promise.all([getSettings(), activeZones()]);
  const rules = settings.logistics;
  const current = (await describeSeller(shop, settings, zones)).values;
  const next = { ...current };

  for (const [key, adminKey, label] of SELLER_FLAGS) {
    if (input[key] === undefined) continue;
    next[key] = readBool(input[key], label);
    if (next[key] && !current[key] && !rules[adminKey]) {
      throw new HttpError(409, `${label} is switched off for the platform. You cannot offer it.`);
    }
  }
  if (input.hours !== undefined) next.hours = readHours(input.hours);
  if (input.dropOffSlots !== undefined) next.dropOffSlots = readSlotIds(input.dropOffSlots, settings, 'Drop-off times');
  if (input.collectionSlots !== undefined) next.collectionSlots = readSlotIds(input.collectionSlots, settings, 'Collection times');
  for (const [key, label] of [['pickupZones', 'Pickup zones'], ['deliveryZones', 'Delivery zones']]) {
    if (input[key] === undefined) continue;
    next[key] = readZoneIds(input[key], zones, label);
    const added = next[key].some((id) => !current[key].includes(id));
    if (added && !rules.sellerZoneOverride) throw new HttpError(409, 'Serving extra zones is not allowed on the platform');
  }
  for (const [key, label] of [['pickupFee', 'Pickup fee'], ['returnFee', 'Return delivery fee']]) {
    if (input[key] === undefined) continue;
    next[key] = readFee(input[key], label);
    if (next[key] !== null) {
      throw new HttpError(409, 'Customer booking charges are disabled; commission is deducted from the seller.');
    }
  }
  if (input.pickupPrepMinutes !== undefined) next.pickupPrepMinutes = readMinutes(input.pickupPrepMinutes, 'Pickup preparation time');
  if (input.returnPrepMinutes !== undefined) next.returnPrepMinutes = readMinutes(input.returnPrepMinutes, 'Return preparation time');
  if (input.collectionInstructions !== undefined) {
    next.collectionInstructions = text(input.collectionInstructions);
    if (next.collectionInstructions.length > 300) throw new HttpError(400, 'Collection instructions can have up to 300 characters');
  }

  const addressOk = L.hasShopAddress(shop);
  const zoneOk = Boolean(L.shopZone(zones, shop));
  if ((next.selfDropOff && !current.selfDropOff) || (next.selfCollection && !current.selfCollection)) {
    if (!addressOk) throw new HttpError(409, 'Add your shop address and map pin before customers can come to the shop');
  }
  if ((next.sellerPickup && !current.sellerPickup) || (next.sellerDelivery && !current.sellerDelivery)) {
    if (!zoneOk) throw new HttpError(409, 'Your shop must be inside a service zone to offer pickup or delivery');
  }
  // What customers will actually be able to choose.
  const on = (key, adminKey) => next[key] && rules[adminKey];
  if (!on('selfDropOff', 'selfDropOffEnabled') && !on('sellerPickup', 'sellerPickupEnabled')) {
    throw new HttpError(400, 'Keep at least one way for customers to send their clothes');
  }
  if (!on('selfCollection', 'selfCollectionEnabled') && !on('sellerDelivery', 'sellerDeliveryEnabled')) {
    throw new HttpError(400, 'Keep at least one way for customers to get their clothes back');
  }
  // A self-service option needs times the shop is open for.
  if (next.hours.length && next.hours.every((h) => h.closed)) {
    throw new HttpError(400, 'Open on at least one day');
  }

  const changes = Object.fromEntries(
    Object.keys(next)
      .filter((key) => JSON.stringify(next[key]) !== JSON.stringify(current[key]))
      .map((key) => [key, { from: current[key], to: next[key] }]),
  );
  if (!Object.keys(changes).length) return describeSeller(shop, settings, zones);
  shop.logistics = { ...next, updatedAt: new Date() };
  await shop.save();
  await AssignmentAuditLog.create({ actor, action: 'seller_logistics_updated', changes: { shop: String(shop._id), ...changes } });
  return describeSeller(shop, settings, zones);
}

export { readAdmin, updateAdmin, adminAudit, describeAdmin, describeSeller, updateSeller, FLAGS, NUMBERS, FEES };
