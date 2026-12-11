/**
 * Reminders and no-shows for legs the customer does themselves:
 *
 *   drop-off reminder   shortly before the drop-off slot starts
 *   drop-off missed     the slot ended a grace period ago and nothing came in
 *   collection reminder the order has been ready for some hours
 *   uncollected         the order has been ready for some days
 *
 * Each is claimed with one conditional update, so it is announced once however
 * many servers run this. The announcement is a JobEvent row the notifier sends.
 * Nothing here changes the booking: a missed drop-off or an uncollected order
 * is flagged for the customer and the shop to sort out, never cancelled silently.
 */
import { Order, STAGE } from '../models/Order.js';
import { getSettings } from '../models/Settings.js';
import { logEvent } from './assignment.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const BATCH = 100;

async function claimEach(filter, field, action, leg, now, note = () => '') {
  const due = await Order.find({ cancelled: false, [field]: null, ...filter }).limit(BATCH);
  let count = 0;
  for (const order of due) {
    const { modifiedCount } = await Order.updateOne({ _id: order._id, cancelled: false, [field]: null }, { [field]: now });
    if (!modifiedCount) continue;
    await logEvent(order.code, action, { leg, note: note(order) });
    count += 1;
  }
  return count;
}

async function sweep(now = new Date()) {
  const rules = (await getSettings()).logistics;
  const at = (ms) => new Date(now.getTime() + ms);
  const dropOff = { pickupMethod: 'SELF_DROP_OFF', stage: STAGE.BOOKED, shopReceivedAt: null };
  const ready = { returnMethod: 'SELF_COLLECTION', stage: STAGE.READY };

  return {
    dropOffReminders: await claimEach(
      {
        ...dropOff,
        'pickupDetails.scheduledAt': { $lte: at(rules.dropOffReminderMinutes * MINUTE) },
        'pickupDetails.windowEndAt': { $gt: now },
      },
      'pickupDetails.reminderAt',
      'dropoff_reminder',
      'pickup',
      now,
      (order) => order.pickupDetails?.slotLabel ?? '',
    ),
    dropOffsMissed: await claimEach(
      { ...dropOff, 'pickupDetails.windowEndAt': { $lte: at(-rules.dropOffGraceMinutes * MINUTE) } },
      'pickupDetails.missedAt',
      'dropoff_missed',
      'pickup',
      now,
    ),
    collectionReminders: await claimEach(
      { ...ready, 'returnDetails.readyAt': { $lte: at(-rules.collectionReminderHours * HOUR) } },
      'returnDetails.reminderAt',
      'collection_reminder',
      'delivery',
      now,
    ),
    uncollected: await claimEach(
      { ...ready, 'returnDetails.readyAt': { $lte: at(-rules.uncollectedDays * 24 * HOUR) } },
      'returnDetails.missedAt',
      'uncollected',
      'delivery',
      now,
    ),
  };
}

export { sweep };
