/** How many pickups each time can take on one day. */
import { Order } from '../models/Order.js';
import { PaymentSession } from '../models/PaymentSession.js';
import { Counter } from '../models/Counter.js';
import { HttpError } from '../utils/http.js';
import { dayKey } from '../utils/time.js';

/**
 * Driver pickups per "day|slot" from today on, including online payments still
 * in progress. Customers dropping clothes off themselves need no driver and do
 * not count.
 */
async function booked(match, session) {
  const orders = await Order.find({ cancelled: false, pickupMethod: { $ne: 'SELF_DROP_OFF' }, ...match('') })
    .select('pickupDay pickupSlot')
    .session(session ?? null);
  const paying = await PaymentSession.find({
    status: 'pending',
    expiresAt: { $gt: new Date() },
    'orderDraft.pickupMethod': { $ne: 'SELF_DROP_OFF' },
    ...match('orderDraft.'),
  })
    .select('orderDraft')
    .session(session ?? null);

  const counts = new Map();
  for (const { pickupDay, pickupSlot } of [...orders, ...paying.map((p) => p.orderDraft)]) {
    const key = `${pickupDay}|${pickupSlot}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** The days on which each limited slot has no room, by slot id. */
async function fullDays(slots) {
  const limited = slots.filter((slot) => slot.capacity > 0);
  if (!limited.length) return {};
  const ids = limited.map((slot) => slot.id);
  const counts = await booked((prefix) => ({
    [`${prefix}pickupDay`]: { $gte: dayKey() },
    [`${prefix}pickupSlot`]: { $in: ids },
  }));

  const full = {};
  for (const [key, count] of counts) {
    const [day, id] = key.split('|');
    if (count >= limited.find((slot) => slot.id === id).capacity) (full[id] ??= []).push(day);
  }
  return full;
}

/** Refuses a booking for a full time. Must run inside the checkout transaction. */
async function assertRoom(slot, day, session) {
  if (!(slot.capacity > 0)) return;
  const lock = `slot:${day}:${slot.id}`;
  try {
    await Counter.updateOne({ _id: lock }, { $setOnInsert: { seq: 0 } }, { upsert: true });
  } catch (err) {
    if (err.code !== 11000) throw err;
  }
  // Writing the same record makes checkouts for this time wait for each other,
  // so two of them cannot both take the last place.
  await Counter.updateOne({ _id: lock }, { $inc: { seq: 1 } }, { session });

  const counts = await booked(
    (prefix) => ({ [`${prefix}pickupDay`]: day, [`${prefix}pickupSlot`]: slot.id }),
    session,
  );
  if ((counts.get(`${day}|${slot.id}`) ?? 0) >= slot.capacity) {
    throw new HttpError(409, 'That pickup time is full. Choose another.');
  }
}

export { fullDays, assertRoom };
