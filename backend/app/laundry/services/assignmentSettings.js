// Admin control of the driver and assignment rules, with a record of every change.
import { getSettings } from '../models/Settings.js';
import { AssignmentAuditLog } from '../models/AssignmentAuditLog.js';
import { HttpError } from '../utils/http.js';

const FLAGS = [
  ['personalDriversEnabled', 'Seller personal drivers'],
  ['driverSelfRegistration', 'Driver self-registration'],
  ['independentDriversEnabled', 'Independent drivers (zone broadcast)'],
  ['zoneMatching', 'Match drivers to the booking zone'],
  ['adjacentZones', 'Include drivers from any zone'],
  ['autoBroadcast', 'Broadcast automatically when the seller window ends'],
];

const NUMBERS = [
  ['personalMinutesDefault', 'Default seller window (minutes)', 5, 1440],
  ['personalMinutesMax', 'Longest seller window (minutes)', 5, 1440],
  ['pickupBufferMinutes', 'Seller must assign this long before pickup (minutes)', 0, 720],
  ['personalOfferMinutes', 'Time a personal driver has to answer (minutes)', 1, 240],
  ['broadcastSeconds', 'Broadcast timeout (seconds)', 30, 3600],
  ['maxBroadcastRetries', 'Broadcast retries', 0, 20],
  ['maxActiveBookings', 'Most active bookings per driver', 1, 50],
  ['maxBroadcastRadiusKm', 'Broadcast radius (km)', 1, 100],
  ['escalationMinutes', 'Alert admin after a failed broadcast (minutes)', 1, 1440],
  ['driverCancelLimitPerDay', 'Cancellations a driver may make per day', 0, 50],
];

const keys = () => [...FLAGS, ...NUMBERS].map(([key]) => key);

function describe(settings) {
  const rules = settings.assignment;
  return {
    values: Object.fromEntries(keys().map((key) => [key, rules[key]])),
    fields: {
      flags: FLAGS.map(([key, label]) => ({ key, label })),
      numbers: NUMBERS.map(([key, label, min, max]) => ({ key, label, min, max })),
    },
  };
}

async function read() {
  return describe(await getSettings());
}

/** Checks a change and returns what actually differs from the saved rules. */
function validate(input, current) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Invalid request');
  const next = {};
  for (const [key, value] of Object.entries(input)) {
    const flag = FLAGS.find(([k]) => k === key);
    const number = NUMBERS.find(([k]) => k === key);
    if (!flag && !number) throw new HttpError(400, `Unknown setting: ${key}`);
    if (flag) {
      if (typeof value !== 'boolean') throw new HttpError(400, `${flag[1]} must be on or off`);
      next[key] = value;
    } else {
      const [, label, min, max] = number;
      const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
        throw new HttpError(400, `${label} must be a whole number from ${min} to ${max}`);
      }
      next[key] = n;
    }
  }
  const merged = { ...current, ...next };
  if (merged.personalMinutesDefault > merged.personalMinutesMax) {
    throw new HttpError(400, 'The default seller window cannot be longer than the longest window');
  }
  return Object.fromEntries(Object.entries(next).filter(([key, value]) => current[key] !== value));
}

async function update(input, actor) {
  const settings = await getSettings();
  const current = settings.assignment.toObject();
  const changed = validate(input, current);
  if (!Object.keys(changed).length) return describe(settings);

  const changes = Object.fromEntries(Object.entries(changed).map(([key, to]) => [key, { from: current[key], to }]));
  for (const [key, value] of Object.entries(changed)) settings.assignment[key] = value;
  await settings.save();
  await AssignmentAuditLog.create({ actor, action: 'settings_updated', changes });
  return describe(settings);
}

async function audit(limit = 50) {
  const rows = await AssignmentAuditLog.find().sort({ createdAt: -1 }).limit(limit);
  return rows.map((r) => ({ id: r.id, actor: r.actor, action: r.action, changes: r.changes, at: r.createdAt }));
}

async function record(actor, action, changes) {
  await AssignmentAuditLog.create({ actor, action, changes });
}

export { read, update, audit, record, validate, describe, FLAGS, NUMBERS };
