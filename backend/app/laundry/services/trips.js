/**
 * The standard trip lifecycle, the same for every driver trip:
 *
 *   offered -> accepted -> heading_to_pickup -> arrived_at_pickup -> picked_up
 *           -> heading_to_drop -> arrived_at_drop -> completed
 *
 * and, from any open status, declined | expired | missed | cancelled.
 *
 * "Pickup point" and "drop point" depend on the trip. A pickup trip collects
 * from the customer and drops at the shop; a delivery trip collects from the
 * shop and drops at the customer.
 *
 *   status                 pickup trip                  delivery trip
 *   heading_to_pickup      driver taps                  driver taps
 *   arrived_at_pickup      driver taps                  driver taps
 *   picked_up              customer's OTP               shop confirms hand-over
 *   heading_to_drop        driver taps                  driver taps
 *   arrived_at_drop        driver taps                  driver taps
 *   completed              shop confirms receipt        customer's OTP
 *
 * The four steps a driver taps are optional: a trip may skip them, never go back.
 * Every change is one compare-and-set on the job, so two changes at once cannot
 * both win, and each one writes a JobEvent row: the audit trail.
 *
 * `Job.status` is unchanged and stays what pay, stats and eligibility read. A
 * pickup job is `done` at the customer's OTP, while its trip goes on to the shop.
 */
import { Job } from '../models/Job.js';
import { JobEvent } from '../models/JobEvent.js';
import { HttpError } from '../utils/http.js';
import { isFresh } from './location.js';

const FLOW = [
  'offered',
  'accepted',
  'heading_to_pickup',
  'arrived_at_pickup',
  'picked_up',
  'heading_to_drop',
  'arrived_at_drop',
  'completed',
];
const ENDED = ['declined', 'expired', 'missed', 'cancelled'];
const rank = (status) => FLOW.indexOf(status);

// The steps a driver taps, each with the earliest status it may follow.
const DRIVER_STEPS = {
  heading_to_pickup: 'accepted',
  arrived_at_pickup: 'accepted',
  heading_to_drop: 'picked_up',
  arrived_at_drop: 'picked_up',
};

const LABELS = {
  pickup: {
    offered: 'Request sent',
    accepted: 'Accepted',
    heading_to_pickup: 'On the way to the customer',
    arrived_at_pickup: 'At the customer',
    picked_up: 'Clothes collected',
    heading_to_drop: 'On the way to the shop',
    arrived_at_drop: 'At the shop',
    completed: 'Handed to the shop',
  },
  delivery: {
    offered: 'Request sent',
    accepted: 'Accepted',
    heading_to_pickup: 'On the way to the shop',
    arrived_at_pickup: 'At the shop',
    picked_up: 'Collected from the shop',
    heading_to_drop: 'On the way to the customer',
    arrived_at_drop: 'At the customer',
    completed: 'Delivered',
  },
  ended: { declined: 'Declined', expired: 'Request expired', missed: 'Missed', cancelled: 'Cancelled' },
};

const labelFor = (leg, status) => LABELS[leg]?.[status] ?? LABELS.ended[status] ?? status;

/** The trip status a job's coarse status implies. */
function impliedBy(job) {
  if (job.status === 'offered') return 'offered';
  if (job.status === 'assigned') return 'accepted';
  if (job.status === 'done') return job.type === 'pickup' ? 'picked_up' : 'completed';
  return job.status;
}

/** Where the trip is. Jobs from before trips were tracked have no `tripStatus`. */
const current = (job) => job.tripStatus ?? impliedBy(job);

/** Whether `from` may move to `to`: forward along the flow, or to an end while open. */
function canMove(from, to) {
  if (from === to || ENDED.includes(from) || from === 'completed') return false;
  if (ENDED.includes(to)) return true;
  return rank(to) > rank(from);
}

/** Why a driver may not tap `to` on this job now, or null. */
function whyNotStep(job, to) {
  const gate = DRIVER_STEPS[to];
  if (!gate) return 'Unknown trip status';
  const from = current(job);
  if (ENDED.includes(from) || from === 'completed' || job.status === 'offered') {
    return 'This trip is not open any more';
  }
  if (rank(from) >= rank(to)) return 'The trip is already past that step';
  if (rank(from) < rank(gate)) {
    return job.type === 'pickup'
      ? 'Collect the clothes with the customer’s OTP first'
      : 'Ask the shop to confirm it handed you the clothes first';
  }
  return null;
}

/** The steps the driver can tap next, in order. */
const nextSteps = (job) => Object.keys(DRIVER_STEPS).filter((to) => !whyNotStep(job, to));

/** The trip as the apps see it. Never carries the driver's coordinates. */
function tripView(job) {
  const status = current(job);
  return {
    status,
    label: labelFor(job.type, status),
    steps: nextSteps(job).map((to) => ({ status: to, label: labelFor(job.type, to) })),
    timeline: (job.tripTimes ?? []).map(({ status: s, at }) => ({ status: s, label: labelFor(job.type, s), at })),
  };
}

const point = (location) =>
  location && Number.isFinite(location.lat) && Number.isFinite(location.lng)
    ? { lat: location.lat, lng: location.lng }
    : undefined;

/**
 * Moves a trip to `to` and records who did it. Returns the updated job, or null
 * if the move does not apply (already there, gone back, or the trip has ended).
 * Reads the job afresh, so a caller's stale copy never loses a valid move.
 */
async function move(job, to, { actor = 'system', actorId = null, location, note = '' } = {}) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const fresh = await Job.findById(job._id).select('orderId type driver status tripStatus');
    if (!fresh) return null;
    const from = current(fresh);
    if (!canMove(from, to)) return null;

    const at = new Date();
    const where = point(location);
    const updated = await Job.findOneAndUpdate(
      { _id: fresh._id, tripStatus: fresh.tripStatus ?? null },
      { tripStatus: to, $push: { tripTimes: { status: to, at, ...where } } },
      { returnDocument: 'after' },
    );
    if (!updated) continue; // someone else moved it first: look again
    await JobEvent.create({
      orderCode: fresh.orderId,
      job: fresh._id,
      driver: fresh.driver,
      action: 'trip_status',
      leg: fresh.type,
      from,
      to,
      actorType: actor,
      actorId,
      location: where,
      note,
      at,
    });
    return updated;
  }
  return null;
}

/** Records a trip that was just offered. */
async function recordOffered(job, { actor = 'system', actorId = null, note } = {}) {
  await JobEvent.create({
    orderCode: job.orderId,
    job: job._id,
    driver: job.driver,
    action: 'trip_status',
    leg: job.type,
    from: null,
    to: 'offered',
    actorType: actor,
    actorId,
    note: note || job.assignmentType || '',
    at: job.tripTimes?.[0]?.at ?? new Date(),
  });
}

/**
 * Brings the trip into line with a change to the job's coarse status. Without
 * an actor, the driver is assumed for what only a driver does.
 */
async function syncStatus(job, by) {
  const to = impliedBy(job);
  const driverDid = ['assigned', 'declined', 'done', 'missed'].includes(job.status);
  const actor = by ?? (driverDid ? { actor: 'driver', actorId: job.driver?._id ?? job.driver } : {});
  return move(job, to, { note: job.missedReason ?? '', ...actor });
}

/**
 * For a job that is one stop of a bulk-assigned run: the reason the driver
 * must not move it yet, because an earlier stop of the same run has not had
 * its clothes collected (pickup) or delivered (delivery), or null if clear.
 * A stop the driver declined, gave back, or missed never blocks the rest.
 */
async function routeBlock(job) {
  if (!job.route?.id || !job.route.seq || job.route.seq <= 1) return null;
  const earlier = await Job.find({ 'route.id': job.route.id, 'route.seq': { $lt: job.route.seq } }).select(
    'route status tripStatus orderId type',
  );
  const doneEnough = (e) => rank(e.type === 'pickup' ? 'picked_up' : 'completed');
  const blocking = earlier
    .filter((e) => !ENDED.includes(e.status) && e.status !== 'done')
    .find((e) => rank(current(e)) < doneEnough(e));
  return blocking ? `Finish stop ${blocking.route.seq} (#${blocking.orderId}) first.` : null;
}

/** A step the driver tapped. The driver's own position is kept with it, if fresh. */
async function driverStep(driver, jobId, to, body = {}) {
  if (!Object.hasOwn(DRIVER_STEPS, to)) throw new HttpError(400, 'Choose a trip status');
  const job = await Job.findOne({ _id: jobId, driver: driver._id });
  if (!job) throw new HttpError(404, 'Job not found');
  const reason = whyNotStep(job, to);
  if (reason) throw new HttpError(409, reason);
  const blocked = await routeBlock(job);
  if (blocked) throw new HttpError(409, blocked);

  const sent = point(body);
  const location = sent ?? (isFresh(driver.location) ? point(driver.location) : undefined);
  const moved = await move(job, to, { actor: 'driver', actorId: driver._id, location });
  if (!moved) throw new HttpError(409, 'This trip has changed. Refresh and try again.');
  return moved;
}

/** The shop confirmed it has the clothes: the pickup trip ends. */
async function completePickup(code, by = {}) {
  const job = await Job.findOne({ orderId: code, type: 'pickup', status: 'done' }).sort({ closedAt: -1 });
  if (!job) return null;
  return move(job, 'completed', by);
}

/** The shop handed the clothes to the delivery driver. */
async function collectFromShop(code, by = {}) {
  const job = await Job.findOne({ orderId: code, type: 'delivery', status: 'assigned', current: true });
  if (!job) return null;
  return move(job, 'picked_up', by);
}

export { FLOW, ENDED, DRIVER_STEPS, labelFor, current, canMove, whyNotStep, routeBlock, tripView, move, recordOffered, syncStatus, driverStep, completePickup, collectFromShop };
