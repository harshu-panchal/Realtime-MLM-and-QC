/**
 * Seller-first driver assignment for bookings at a partner shop, for either
 * trip: the pickup (order.assignment) and the return delivery
 * (order.returnAssignment). Each trip runs the same states on its own:
 *
 *   AWAITING_ESTIMATE -> PERSONAL_WINDOW -> PERSONAL_ASSIGNMENT_EXPIRED
 *                              |                      |
 *                       PERSONAL_ASSIGNED        BROADCASTING -> BROADCAST_FAILED
 *                              |                      |
 *                       DRIVER_ASSIGNED  <------------+
 *
 * The pickup's assignment opens when the booking is placed; the return's when
 * the order is ready (orders.prepareReturn). A leg the customer does themselves
 * never has one. Every deadline is worked out here from server time and stored
 * in UTC. A browser countdown is only a display of `personalDeadlineAt`.
 */
import crypto from 'node:crypto';
import { Order, STAGE } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { Driver } from '../models/Driver.js';
import { Shop } from '../models/Shop.js';
import { JobEvent } from '../models/JobEvent.js';
import { ZoneBroadcast as Broadcast } from '../models/ZoneBroadcast.js';
import { AssignmentTask } from '../models/AssignmentTask.js';
import { SellerDriverLink } from '../models/SellerDriverLink.js';
import { getSettings } from '../models/Settings.js';
import { atTime } from '../utils/time.js';
import { HttpError } from '../utils/http.js';
import { OPEN_JOB, legFor, nextDue, assignDriver } from './orders.js';
import { openJobsByDriver, whyNot } from './driverEligibility.js';
import * as trips from './trips.js';
import * as __broadcast from './broadcast.js';
import * as logistics from './logistics.js';
import { straightLineKm, hasPoint } from './distance.js';

const MINUTE = 60_000;
const LEASE_MS = 60_000;
const TICK_MS = 10_000;
const BATCH = 100;
// A return with no chosen time is due by the evening, like any delivery.
const DELIVERY_START = '15:00';
const DELIVERY_BY = '18:30';

/**
 * The two trips. `stage` is the order stage in which the seller can still
 * arrange the trip. Pickup task names are those used before return trips existed.
 */
const LEGS = {
  pickup: {
    field: 'assignment',
    stage: STAGE.BOOKED,
    noun: 'pickup',
    tasks: { deadline: 'personal_deadline', expiry: 'broadcast_expiry', escalate: 'escalate' },
  },
  delivery: {
    field: 'returnAssignment',
    stage: STAGE.READY,
    noun: 'return delivery',
    tasks: { deadline: 'return_personal_deadline', expiry: 'return_broadcast_expiry', escalate: 'return_escalate' },
  },
};
const TASKS = Object.fromEntries(
  Object.entries(LEGS).flatMap(([leg, { tasks }]) => Object.entries(tasks).map(([kind, type]) => [type, { leg, kind }])),
);
const taskType = (leg, kind) => LEGS[leg].tasks[kind];
const path = (leg, key) => `${LEGS[leg].field}.${key}`;
const stateOf = (order, leg) => order?.[LEGS[leg].field];

const WINDOW_STATES = ['AWAITING_ESTIMATE', 'PERSONAL_WINDOW'];
// States in which the seller may still pick one of their own drivers.
const PERSONAL_OK = ['AWAITING_ESTIMATE', 'PERSONAL_WINDOW', 'PERSONAL_ASSIGNMENT_EXPIRED', 'BROADCAST_FAILED'];
const OPEN_STATES = [...PERSONAL_OK, 'PERSONAL_ASSIGNED', 'BROADCASTING', 'DRIVER_ASSIGNED'];

const slotOf = (settings, order) => settings.slots.find((s) => s.id === order.pickupSlot) ?? settings.slots[0];

/**
 * The day and the start of the trip's time, the next time it can happen. A
 * return cannot start before the shop's preparation time after the order is ready.
 */
function tripWindow(order, settings, leg = 'pickup') {
  if (leg === 'pickup') {
    const slot = slotOf(settings, order);
    const { day } = nextDue(slot.end, order.pickupDay);
    return { day, slotLabel: slot.label, startAt: atTime(day, slot.start) };
  }
  const slot = order.returnSlot ? settings.slots.find((s) => s.id === order.returnSlot) : null;
  const { day } = nextDue(slot?.end ?? DELIVERY_BY, order.deliveryDay);
  let startAt = atTime(day, slot?.start ?? DELIVERY_START);
  const ready = order.returnDetails?.readyAt;
  const prep = order.returnDetails?.prepMinutes ?? 0;
  if (ready && prep) startAt = new Date(Math.max(startAt.getTime(), ready.getTime() + prep * MINUTE));
  return { day, slotLabel: slot?.label ?? '', startAt };
}

/** The pickup's window. Kept for callers from before return trips. */
const pickupWindow = (order, settings) => tripWindow(order, settings, 'pickup');

/** The last moment the seller's own driver can still be found, or null if past. */
function latestDeadline(order, settings, now = new Date(), leg = 'pickup') {
  const { startAt } = tripWindow(order, settings, leg);
  const latest = new Date(startAt.getTime() - settings.assignment.pickupBufferMinutes * MINUTE);
  return latest > now ? latest : null;
}

const logEvent = (order, action, { job, driver, from, to, actorType = 'system', actorId, note, leg } = {}) =>
  JobEvent.create({
    orderCode: order.code ?? order,
    job: job?._id,
    driver: driver?._id ?? driver,
    action,
    leg,
    from,
    to,
    actorType,
    actorId,
    note,
  });

/** An order the seller can still act on for this trip. */
function assertWorkable(order, leg = 'pickup') {
  if (!stateOf(order, leg)?.state) {
    throw new HttpError(
      409,
      leg === 'pickup'
        ? 'This booking does not use seller assignment'
        : 'The return trip of this booking does not use seller assignment',
    );
  }
  if (order.cancelled) throw new HttpError(409, 'This booking is cancelled');
  if (legFor(order) !== leg || order.stage !== LEGS[leg].stage) {
    throw new HttpError(409, `The ${LEGS[leg].noun} for this booking is already arranged`);
  }
}

// ---------------------------------------------------------------- scheduler

async function schedule(code, runAt, type = LEGS.pickup.tasks.deadline) {
  await AssignmentTask.findOneAndUpdate(
    { key: `${type}:${code}` },
    {
      type,
      orderCode: code,
      runAt,
      status: 'pending',
      attempts: 0,
      $unset: { leaseUntil: 1, doneAt: 1, lastError: 1 },
    },
    { upsert: true },
  );
}

/** Stops every timer and running broadcast of the booking, or of one trip of it. */
async function cancelFor(code, leg) {
  const types = leg ? Object.values(LEGS[leg].tasks) : null;
  await AssignmentTask.updateMany(
    { orderCode: code, status: { $in: ['pending', 'running'] }, ...(types && { type: { $in: types } }) },
    { status: 'cancelled', doneAt: new Date() },
  );
  await Broadcast.updateMany(
    { orderCode: code, status: 'active', ...(leg && { tripType: leg }) },
    { status: 'cancelled', closedAt: new Date(), closeReason: leg ? 'The trip is no longer needed' : 'Booking cancelled' },
  );
}

/** Closes the seller's own-driver window. Safe to call any number of times. */
async function expireWindow(code, { force = false, now = new Date(), leg = 'pickup' } = {}) {
  const due = force
    ? { [path(leg, 'state')]: { $in: WINDOW_STATES } }
    : { [path(leg, 'state')]: 'PERSONAL_WINDOW', [path(leg, 'personalDeadlineAt')]: { $lte: now } };
  const order = await Order.findOneAndUpdate(
    { code, cancelled: false, stage: LEGS[leg].stage, ...due },
    { [path(leg, 'state')]: 'PERSONAL_ASSIGNMENT_EXPIRED' },
    { returnDocument: 'before' },
  );
  if (!order) return false;
  await logEvent(code, 'window_expired', {
    from: stateOf(order, leg).state,
    to: 'PERSONAL_ASSIGNMENT_EXPIRED',
    leg,
  });
  // A personal broadcast that nobody answered is done too; it reused this window.
  await Broadcast.updateMany(
    { orderCode: code, tripType: leg, scope: 'seller', status: 'active' },
    { status: 'expired', closedAt: now, closeReason: 'No driver accepted in time' },
  );
  const { assignment: rules } = await getSettings();
  // Only once the seller's time has really ended, and only if an admin switched it on.
  if ((rules.autoBroadcast || rules.autoPersonalBroadcast) && rules.independentDriversEnabled) {
    await __broadcast
      .startFor(code, leg)
      .catch((err) => console.warn('Automatic broadcast skipped', code, err.message));
  }
  return true;
}

async function runTask(task) {
  const kind = TASKS[task.type];
  if (kind?.kind === 'deadline') await expireWindow(task.orderCode, { leg: kind.leg });
  else await __broadcast.runTask(task);
}

async function runDueTasks() {
  const now = new Date();
  for (let i = 0; i < BATCH; i += 1) {
    const task = await AssignmentTask.findOneAndUpdate(
      {
        $or: [
          { status: 'pending', runAt: { $lte: now } },
          { status: 'running', leaseUntil: { $lte: now } },
        ],
      },
      { status: 'running', leaseUntil: new Date(Date.now() + LEASE_MS), $inc: { attempts: 1 } },
      { returnDocument: 'after', sort: { runAt: 1 } },
    );
    if (!task) return;
    try {
      await runTask(task);
      // Skipped if the task was cancelled or rescheduled while it ran.
      await AssignmentTask.updateOne(
        { _id: task._id, status: 'running', runAt: task.runAt },
        { status: 'done', doneAt: new Date() },
      );
    } catch (err) {
      await AssignmentTask.updateOne({ _id: task._id }, { lastError: err.message, leaseUntil: new Date() });
    }
  }
}

// The order stages in which a driver can hold each trip.
const HELD_STAGES = {
  pickup: { $lt: STAGE.PICKED_UP },
  delivery: { $in: [STAGE.READY, STAGE.OUT_FOR_DELIVERY] },
};

/** Puts right whatever a missed task, a crash or an admin's change left behind. */
async function reconcile() {
  const settings = await getSettings();
  const now = new Date();

  for (const leg of Object.keys(LEGS)) {
    const stage = LEGS[leg].stage;
    // Windows that ran out with no task to say so.
    const late = await Order.find({
      cancelled: false,
      stage,
      [path(leg, 'state')]: 'PERSONAL_WINDOW',
      [path(leg, 'personalDeadlineAt')]: { $lte: now },
    })
      .select('code')
      .limit(BATCH);
    for (const { code } of late) await expireWindow(code, { now, leg });

    // A seller who never sent an estimate still must not leave a booking waiting.
    const waiting = await Order.find({ cancelled: false, stage, [path(leg, 'state')]: 'AWAITING_ESTIMATE' }).limit(BATCH);
    for (const order of waiting) {
      if (!latestDeadline(order, settings, now, leg) || !settings.assignment.personalDriversEnabled) {
        await expireWindow(order.code, { force: true, leg });
        continue;
      }
      // With the setting on, ask the seller's own drivers first, automatically,
      // instead of waiting for the seller to send an estimate by hand.
      if (settings.assignment.autoPersonalBroadcast && order.shop?.id) {
        const shop = await Shop.findById(order.shop.id).select('driverPricing');
        const started = shop
          ? await __broadcast
              .startPersonal(order, shop, leg)
              .catch((err) => {
                console.warn('Automatic personal broadcast skipped', order.code, err.message);
                return null;
              })
          : null;
        if (!started) await expireWindow(order.code, { force: true, leg });
      }
    }

    // Assigned on paper, but the driver's job is gone: the seller must act again.
    const held = await Order.find({
      cancelled: false,
      stage: HELD_STAGES[leg],
      [path(leg, 'state')]: { $in: ['PERSONAL_ASSIGNED', 'DRIVER_ASSIGNED'] },
    }).limit(BATCH);
    for (const order of held) {
      const open = await Job.exists({ orderId: order.code, type: leg, status: { $in: OPEN_JOB } });
      if (!open) await reopen(order.code, `No driver holds this ${LEGS[leg].noun} any more`, leg);
    }
  }

  await __broadcast.reconcile();
}

let running = false;
function startAssignmentScheduler() {
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runDueTasks();
      await reconcile();
    } catch (err) {
      console.error('Assignment scheduler failed:', err.message);
    } finally {
      running = false;
    }
  }, TICK_MS).unref();
}

const tick = async () => {
  await runDueTasks();
  await reconcile();
};

// ---------------------------------------------------------------- estimate

/**
 * The seller's estimate. The deadline is that many minutes from now, and must
 * leave the required buffer before the trip. With no time left, the window
 * closes at once and the seller may broadcast.
 */
async function setEstimate(order, minutes, leg = 'pickup') {
  assertWorkable(order, leg);
  if (!WINDOW_STATES.includes(stateOf(order, leg).state)) {
    throw new HttpError(409, 'The time for your own drivers has already ended for this booking.');
  }
  const settings = await getSettings();
  const { assignment: rules } = settings;
  if (!rules.personalDriversEnabled) {
    await expireWindow(order.code, { force: true, leg });
    return { closed: true };
  }

  const now = new Date();
  const latest = latestDeadline(order, settings, now, leg);
  if (!latest) {
    await expireWindow(order.code, { force: true, leg });
    return { closed: true };
  }
  const roomMinutes = Math.floor((latest.getTime() - now.getTime()) / MINUTE);
  const longest = Math.min(rules.personalMinutesMax, roomMinutes);
  if (!Number.isInteger(minutes) || minutes < 1) throw new HttpError(400, 'Enter the estimate in whole minutes');
  if (minutes > longest) {
    throw new HttpError(
      400,
      roomMinutes < rules.personalMinutesMax
        ? `Too long for this ${LEGS[leg].noun}. It must end ${rules.pickupBufferMinutes} minutes before the trip: ${longest} minutes at most.`
        : `The longest estimate is ${longest} minutes.`,
    );
  }

  const deadline = new Date(now.getTime() + minutes * MINUTE);
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, cancelled: false, stage: LEGS[leg].stage, [path(leg, 'state')]: { $in: WINDOW_STATES } },
    {
      [path(leg, 'state')]: 'PERSONAL_WINDOW',
      [path(leg, 'estimatedMinutes')]: minutes,
      [path(leg, 'estimateSetAt')]: now,
      [path(leg, 'personalDeadlineAt')]: deadline,
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(409, 'This booking has changed. Refresh and try again.');
  await schedule(updated.code, deadline, taskType(leg, 'deadline'));
  await logEvent(order.code, 'estimate_set', { to: 'PERSONAL_WINDOW', actorType: 'seller', note: `${minutes} min`, leg });
  return { closed: false, order: updated };
}

/**
 * Called when the trip's time changes. The window may no longer fit, so its
 * deadline is worked out again against the new time.
 */
async function recalculate(order, leg = 'pickup') {
  const a = stateOf(order, leg);
  if (!a?.state || order.cancelled) return;
  if (a.state !== 'PERSONAL_WINDOW') return;
  const settings = await getSettings();
  const now = new Date();
  const latest = latestDeadline(order, settings, now, leg);
  if (!latest) {
    await expireWindow(order.code, { force: true, leg });
    return;
  }
  if (a.personalDeadlineAt > latest) {
    await Order.updateOne(
      { _id: order._id, [path(leg, 'state')]: 'PERSONAL_WINDOW' },
      { [path(leg, 'personalDeadlineAt')]: latest },
    );
    await schedule(order.code, latest, taskType(leg, 'deadline'));
    await logEvent(order.code, 'deadline_recalculated', { actorType: 'system', note: latest.toISOString(), leg });
  }
}

// ---------------------------------------------------------------- personal drivers

/** The seller's own drivers with whether each could take this trip now. */
async function personalDrivers(shopId, order, leg = 'pickup', { allowSameSlot = false } = {}) {
  const settings = await getSettings();
  const links = await SellerDriverLink.find({ shop: shopId, status: 'active', driver: { $ne: null } });
  const drivers = await Driver.find({ _id: { $in: links.map((l) => l.driver) } });
  const byId = new Map(drivers.map((d) => [d.id, d]));
  const open = await openJobsByDriver(drivers.map((d) => d._id));
  const { day, slotLabel } = tripWindow(order, settings, leg);

  return links
    .map((link) => ({ link, driver: byId.get(String(link.driver)) }))
    .filter((row) => row.driver)
    .map(({ link, driver }) => {
      const reason = whyNot(driver, {
        open: open.get(driver.id) ?? [],
        day,
        slotLabel,
        maxActive: settings.assignment.maxActiveBookings,
        leg,
        allowSameSlot,
      });
      return {
        linkId: link.id,
        name: driver.name,
        verification: driver.status,
        online: driver.online,
        activeBookings: (open.get(driver.id) ?? []).length,
        eligible: !reason,
        reason,
        _driver: driver,
      };
    });
}

/** Offers the trip to one of the seller's own drivers. `route` marks it as one
 * stop of a bulk assign: `{id, seq, total}`, shared by every stop in that run. */
async function assignPersonal(order, shop, linkId, leg = 'pickup', route) {
  assertWorkable(order, leg);
  const from = stateOf(order, leg).state;
  if (!PERSONAL_OK.includes(from)) {
    throw new HttpError(409, 'A driver already has this booking, or a broadcast is running.');
  }
  const settings = await getSettings();
  if (!settings.assignment.personalDriversEnabled) throw new HttpError(403, 'Personal drivers are switched off right now.');

  // Ownership comes from the seller's own links, never from the request. A
  // bulk route deliberately puts several stops of the same slot on one
  // driver, so that pairing is not treated as a time-slot conflict here.
  const rows = await personalDrivers(shop._id, order, leg, { allowSameSlot: Boolean(route) });
  const row = rows.find((r) => r.linkId === String(linkId));
  if (!row) throw new HttpError(404, 'Driver not found');
  if (!row.eligible) throw new HttpError(409, `${row.name} cannot take this booking: ${row.reason}.`);

  await assignDriver(order, row._driver, {
    personal: true,
    assignmentType: 'personal',
    shopId: shop._id,
    offerSeconds: settings.assignment.personalOfferMinutes * 60,
    route,
    by: { actor: 'seller', actorId: shop._id },
  });
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, [path(leg, 'state')]: { $in: PERSONAL_OK } },
    { [path(leg, 'state')]: 'PERSONAL_ASSIGNED', [path(leg, 'driverType')]: 'personal' },
    { returnDocument: 'after' },
  );
  const job = await Job.findOne({ orderId: order.code, type: leg, current: true });
  await logEvent(order.code, 'personal_assigned', {
    job,
    driver: row._driver,
    from,
    to: 'PERSONAL_ASSIGNED',
    actorType: 'seller',
    actorId: shop._id,
    leg,
  });
  return updated ?? order;
}

/**
 * A simple nearest-neighbour route out from the shop, through each booking's
 * trip address, for a bulk assign or bulk broadcast. Orders with no map pin
 * keep their given order, placed after every pinned one: good enough to
 * order a run (or a broadcast sequence) without needing a routing service.
 */
function routeOrder(shopPoint, orders, leg) {
  const pinned = [];
  const unpinned = [];
  for (const order of orders) {
    const point = logistics.legPlace(order, leg).location;
    (hasPoint(point) ? pinned : unpinned).push({ order, point });
  }
  const ordered = [];
  let from = hasPoint(shopPoint) ? shopPoint : null;
  const left = [...pinned];
  while (left.length) {
    let bestIndex = 0;
    if (from) {
      let bestKm = Infinity;
      left.forEach((row, i) => {
        const km = straightLineKm(from, row.point);
        if (km < bestKm) {
          bestKm = km;
          bestIndex = i;
        }
      });
    }
    const [next] = left.splice(bestIndex, 1);
    ordered.push(next.order);
    from = next.point;
  }
  return [...ordered, ...unpinned.map((row) => row.order)];
}

/**
 * Offers many bookings' same trip to one of the seller's own drivers at once,
 * in route order out from the shop. Each booking is assigned exactly as
 * assignPersonal would do it alone; one booking failing (already taken,
 * cancelled, the driver now full) never stops the rest.
 */
async function bulkAssignPersonal(shop, codes, linkId, leg = 'pickup') {
  const uniqueCodes = [...new Set(codes)];
  if (!uniqueCodes.length) throw new HttpError(400, 'Choose at least one booking');
  if (uniqueCodes.length > 50) throw new HttpError(400, 'Assign at most 50 bookings at once');
  if (!linkId) throw new HttpError(400, 'Choose a driver');

  const orders = await Order.find({ code: { $in: uniqueCodes }, 'shop.id': shop._id });
  const byCode = new Map(orders.map((o) => [o.code, o]));
  const found = uniqueCodes.map((code) => byCode.get(code)).filter(Boolean);
  const ordered = routeOrder(shop.location, found, leg);

  const results = uniqueCodes.filter((code) => !byCode.has(code)).map((code) => ({ code, ok: false, error: 'Order not found' }));
  // One id ties every stop of this run together; the driver app uses it to
  // show the whole run and to keep the driver from skipping ahead to a later
  // stop before the current one's pickup is done.
  const routeId = crypto.randomUUID();
  for (const [i, order] of ordered.entries()) {
    try {
      await assignPersonal(order, shop, linkId, leg, { id: routeId, seq: i + 1, total: ordered.length });
      results.push({ code: order.code, ok: true });
    } catch (err) {
      results.push({ code: order.code, ok: false, error: err.message });
    }
  }
  return { route: ordered.map((o) => o.code), results };
}

// ---------------------------------------------------------------- job changes

/** Puts the trip back in the seller's hands after a driver lets it go. */
async function reopen(code, note, leg = 'pickup') {
  const order = await Order.findOne({ code });
  const a = stateOf(order, leg);
  if (!a?.state || order.cancelled || legFor(order) !== leg) return;
  const live = await Job.exists({ orderId: code, type: leg, status: { $in: OPEN_JOB } });
  if (live) return;
  const deadline = a.personalDeadlineAt;
  const state = deadline && deadline > new Date() ? 'PERSONAL_WINDOW' : 'PERSONAL_ASSIGNMENT_EXPIRED';
  const moved = await Order.findOneAndUpdate(
    { _id: order._id, [path(leg, 'state')]: { $in: ['PERSONAL_ASSIGNED', 'DRIVER_ASSIGNED', 'BROADCASTING'] } },
    { [path(leg, 'state')]: state, $unset: { [path(leg, 'driverType')]: 1 } },
    { returnDocument: 'before' },
  );
  if (!moved) return;
  if (state === 'PERSONAL_WINDOW') await schedule(order.code, deadline, taskType(leg, 'deadline'));
  await logEvent(code, 'reopened', { from: stateOf(moved, leg).state, to: state, note, leg });
}

/** Keeps the trip's assignment state in step with what a driver did. */
async function onJobChange(job) {
  if (!LEGS[job.type] || !['personal', 'broadcast'].includes(job.assignmentType)) return;
  const leg = job.type;
  const actor = { job, driver: job.driver, actorType: 'driver', actorId: job.driver, leg };

  if (job.status === 'assigned') {
    const moved = await Order.updateOne(
      { code: job.orderId, [path(leg, 'state')]: { $in: ['PERSONAL_ASSIGNED', 'BROADCASTING', 'PERSONAL_WINDOW'] } },
      {
        [path(leg, 'state')]: 'DRIVER_ASSIGNED',
        [path(leg, 'driverType')]: job.assignmentType === 'personal' ? 'personal' : 'independent',
        [path(leg, 'escalated')]: false,
      },
    );
    if (moved.modifiedCount) await logEvent(job.orderId, 'driver_accepted', { ...actor, to: 'DRIVER_ASSIGNED' });
  } else if (['declined', 'expired', 'missed', 'cancelled'].includes(job.status)) {
    await logEvent(job.orderId, `job_${job.status}`, actor);
    await reopen(job.orderId, `Driver ${job.status} the ${LEGS[leg].noun}`, leg);
  }
}

// ---------------------------------------------------------------- views

/** What the seller sees for one trip of a booking. Never carries another seller's data. */
async function view(order, shop, leg = 'pickup') {
  const settings = await getSettings();
  const now = new Date();
  let a = stateOf(order, leg);
  const window = tripWindow(order, settings, leg);
  const workable = !order.cancelled && legFor(order) === leg && order.stage === LEGS[leg].stage;
  if (workable && a.state === 'PERSONAL_WINDOW' && a.personalDeadlineAt && a.personalDeadlineAt <= now) {
    if (await expireWindow(order.code, { now, leg })) {
      order = await Order.findById(order._id);
      a = stateOf(order, leg);
    }
  }
  if (workable && a.state === 'BROADCASTING') {
    const due = await Broadcast.exists({
      orderCode: order.code,
      tripType: leg,
      status: 'active',
      expiresAt: { $lte: now },
    });
    if (due && (await __broadcast.expire(order.code, { now, leg }))) {
      order = await Order.findById(order._id);
      a = stateOf(order, leg);
    }
  }
  const latest = workable ? latestDeadline(order, settings, now, leg) : null;
  const roomMinutes = latest ? Math.floor((latest.getTime() - now.getTime()) / MINUTE) : 0;
  const drivers = workable && PERSONAL_OK.includes(a.state) ? await personalDrivers(shop._id, order, leg) : [];
  const broadcast = workable ? await __broadcast.sellerView(order, settings, leg) : null;
  const job = await Job.findOne({ orderId: order.code, type: leg, current: true, status: { $in: OPEN_JOB } }).populate(
    'driver',
    'name',
  );
  const when = { day: window.day, slotLabel: window.slotLabel, startAt: window.startAt };

  return {
    leg,
    state: a.state,
    serverNow: now,
    estimatedMinutes: a.estimatedMinutes ?? null,
    deadlineAt: a.personalDeadlineAt ?? null,
    defaultMinutes: Math.min(settings.assignment.personalMinutesDefault, Math.max(roomMinutes, 1)),
    longestMinutes: Math.max(Math.min(settings.assignment.personalMinutesMax, roomMinutes), 0),
    // `pickup` is the trip's time, under the name screens used before return trips.
    pickup: when,
    trip: when,
    canSetEstimate: workable && WINDOW_STATES.includes(a.state) && settings.assignment.personalDriversEnabled,
    canAssignPersonal: workable && PERSONAL_OK.includes(a.state) && settings.assignment.personalDriversEnabled,
    canBroadcast: Boolean(broadcast?.canStart),
    broadcast,
    drivers: drivers.map(({ _driver, ...rest }) => rest),
    driver: job
      ? {
          name: job.driver?.name ?? '',
          type: job.assignmentType ?? 'admin',
          status: job.status,
          offerExpiresAt: job.offerExpiresAt ?? null,
          trip: { status: trips.current(job), label: trips.labelFor(job.type, trips.current(job)) },
        }
      : null,
  };
}

export { LEGS, TASKS, OPEN_STATES, PERSONAL_OK, taskType, stateOf, schedule, logEvent, tripWindow, pickupWindow, latestDeadline, assertWorkable, setEstimate, recalculate, personalDrivers, assignPersonal, routeOrder, bulkAssignPersonal, onJobChange, reopen, expireWindow, cancelFor, runDueTasks, reconcile, tick, startAssignmentScheduler, view };
