/**
 * Seller-first driver assignment for bookings at a partner shop.
 *
 *   AWAITING_ESTIMATE -> PERSONAL_WINDOW -> PERSONAL_ASSIGNMENT_EXPIRED
 *                              |                      |
 *                       PERSONAL_ASSIGNED        (broadcast, next phase)
 *                              |
 *                       DRIVER_ASSIGNED
 *
 * Every deadline is worked out here from server time and stored in UTC. A
 * browser countdown is only a display of `personalDeadlineAt`.
 */
const { Order, STAGE } = require('../models/Order');
const { Job } = require('../models/Job');
const { Driver } = require('../models/Driver');
const { JobEvent } = require('../models/JobEvent');
const { ZoneBroadcast: Broadcast } = require('../models/ZoneBroadcast');
const { AssignmentTask } = require('../models/AssignmentTask');
const { SellerDriverLink } = require('../models/SellerDriverLink');
const { getSettings } = require('../models/Settings');
const { atTime } = require('../utils/time');
const { HttpError } = require('../utils/http');
const { OPEN_JOB, legFor, nextDue, assignDriver } = require('./orders');
const { openJobsByDriver, whyNot } = require('./driverEligibility');
const trips = require('./trips');

const MINUTE = 60_000;
const LEASE_MS = 60_000;
const TICK_MS = 10_000;
const BATCH = 100;
const DEADLINE_TASK = 'personal_deadline';

const WINDOW_STATES = ['AWAITING_ESTIMATE', 'PERSONAL_WINDOW'];
// States in which the seller may still pick one of their own drivers.
const PERSONAL_OK = ['AWAITING_ESTIMATE', 'PERSONAL_WINDOW', 'PERSONAL_ASSIGNMENT_EXPIRED', 'BROADCAST_FAILED'];
const OPEN_STATES = [...PERSONAL_OK, 'PERSONAL_ASSIGNED', 'BROADCASTING', 'DRIVER_ASSIGNED'];

const slotOf = (settings, order) => settings.slots.find((s) => s.id === order.pickupSlot) ?? settings.slots[0];

/** The day and the start of the customer's pickup slot, the next time it can happen. */
function pickupWindow(order, settings) {
  const slot = slotOf(settings, order);
  const { day } = nextDue(slot.end, order.pickupDay);
  return { day, slotLabel: slot.label, startAt: atTime(day, slot.start) };
}

/** The last moment the seller's own driver can still be found, or null if past. */
function latestDeadline(order, settings, now = new Date()) {
  const { startAt } = pickupWindow(order, settings);
  const latest = new Date(startAt.getTime() - settings.assignment.pickupBufferMinutes * MINUTE);
  return latest > now ? latest : null;
}

const logEvent = (order, action, { job, driver, from, to, actorType = 'system', actorId, note } = {}) =>
  JobEvent.create({
    orderCode: order.code ?? order,
    job: job?._id,
    driver: driver?._id ?? driver,
    action,
    from,
    to,
    actorType,
    actorId,
    note,
  });

/** An order the seller can still act on for pickup. */
function assertWorkable(order) {
  if (!order.assignment?.state) throw new HttpError(409, 'This booking does not use seller assignment');
  if (order.cancelled) throw new HttpError(409, 'This booking is cancelled');
  if (legFor(order) !== 'pickup' || order.stage > STAGE.BOOKED) {
    throw new HttpError(409, 'The pickup for this booking is already arranged');
  }
}

// ---------------------------------------------------------------- scheduler

async function schedule(code, runAt, type = DEADLINE_TASK) {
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

async function cancelFor(code) {
  await AssignmentTask.updateMany(
    { orderCode: code, status: { $in: ['pending', 'running'] } },
    { status: 'cancelled', doneAt: new Date() },
  );
  await Broadcast.updateMany(
    { orderCode: code, status: 'active' },
    { status: 'cancelled', closedAt: new Date(), closeReason: 'Booking cancelled' },
  );
}

/** Closes the seller's own-driver window. Safe to call any number of times. */
async function expireWindow(code, { force = false, now = new Date() } = {}) {
  const due = force
    ? { 'assignment.state': { $in: WINDOW_STATES } }
    : { 'assignment.state': 'PERSONAL_WINDOW', 'assignment.personalDeadlineAt': { $lte: now } };
  const order = await Order.findOneAndUpdate(
    { code, cancelled: false, stage: STAGE.BOOKED, ...due },
    { 'assignment.state': 'PERSONAL_ASSIGNMENT_EXPIRED' },
    { returnDocument: 'before' },
  );
  if (!order) return false;
  await logEvent(code, 'window_expired', { from: order.assignment.state, to: 'PERSONAL_ASSIGNMENT_EXPIRED' });
  const { assignment: rules } = await getSettings();
  // Only once the seller's time has really ended, and only if an admin switched it on.
  if (rules.autoBroadcast && rules.independentDriversEnabled) {
    await require('./broadcast')
      .startFor(code)
      .catch((err) => console.warn('Automatic broadcast skipped', code, err.message));
  }
  return true;
}

async function runTask(task) {
  if (task.type === DEADLINE_TASK) await expireWindow(task.orderCode);
  else await require('./broadcast').runTask(task);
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

/** Puts right whatever a missed task, a crash or an admin's change left behind. */
async function reconcile() {
  const settings = await getSettings();
  const now = new Date();

  // Windows that ran out with no task to say so.
  const late = await Order.find({
    cancelled: false,
    stage: STAGE.BOOKED,
    'assignment.state': 'PERSONAL_WINDOW',
    'assignment.personalDeadlineAt': { $lte: now },
  })
    .select('code')
    .limit(BATCH);
  for (const { code } of late) await expireWindow(code, { now });

  // A seller who never sent an estimate still must not leave a booking waiting.
  const waiting = await Order.find({ cancelled: false, stage: STAGE.BOOKED, 'assignment.state': 'AWAITING_ESTIMATE' })
    .limit(BATCH);
  for (const order of waiting) {
    if (!latestDeadline(order, settings, now) || !settings.assignment.personalDriversEnabled) {
      await expireWindow(order.code, { force: true });
    }
  }

  // Assigned on paper, but the driver's job is gone: the seller must act again.
  const held = await Order.find({
    cancelled: false,
    stage: { $lt: STAGE.PICKED_UP },
    'assignment.state': { $in: ['PERSONAL_ASSIGNED', 'DRIVER_ASSIGNED'] },
  }).limit(BATCH);
  for (const order of held) {
    const open = await Job.exists({ orderId: order.code, type: 'pickup', status: { $in: OPEN_JOB } });
    if (!open) await reopen(order.code, 'No driver holds this pickup any more');
  }

  await require('./broadcast').reconcile();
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
 * leave the required buffer before pickup. With no time left, the window closes
 * at once and the seller may broadcast.
 */
async function setEstimate(order, minutes) {
  assertWorkable(order);
  if (!WINDOW_STATES.includes(order.assignment.state)) {
    throw new HttpError(409, 'The time for your own drivers has already ended for this booking.');
  }
  const settings = await getSettings();
  const { assignment: rules } = settings;
  if (!rules.personalDriversEnabled) {
    await expireWindow(order.code, { force: true });
    return { closed: true };
  }

  const now = new Date();
  const latest = latestDeadline(order, settings, now);
  if (!latest) {
    await expireWindow(order.code, { force: true });
    return { closed: true };
  }
  const roomMinutes = Math.floor((latest.getTime() - now.getTime()) / MINUTE);
  const longest = Math.min(rules.personalMinutesMax, roomMinutes);
  if (!Number.isInteger(minutes) || minutes < 1) throw new HttpError(400, 'Enter the estimate in whole minutes');
  if (minutes > longest) {
    throw new HttpError(
      400,
      roomMinutes < rules.personalMinutesMax
        ? `Too long for this pickup. It must end ${rules.pickupBufferMinutes} minutes before pickup: ${longest} minutes at most.`
        : `The longest estimate is ${longest} minutes.`,
    );
  }

  const deadline = new Date(now.getTime() + minutes * MINUTE);
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, cancelled: false, stage: STAGE.BOOKED, 'assignment.state': { $in: WINDOW_STATES } },
    {
      'assignment.state': 'PERSONAL_WINDOW',
      'assignment.estimatedMinutes': minutes,
      'assignment.estimateSetAt': now,
      'assignment.personalDeadlineAt': deadline,
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw new HttpError(409, 'This booking has changed. Refresh and try again.');
  await schedule(updated.code, deadline);
  await logEvent(order.code, 'estimate_set', { to: 'PERSONAL_WINDOW', actorType: 'seller', note: `${minutes} min` });
  return { closed: false, order: updated };
}

/**
 * Called when the customer's pickup slot changes. The window may no longer fit,
 * so its deadline is worked out again against the new slot.
 */
async function recalculate(order) {
  if (!order.assignment?.state || order.cancelled) return;
  if (order.assignment.state !== 'PERSONAL_WINDOW') return;
  const settings = await getSettings();
  const now = new Date();
  const latest = latestDeadline(order, settings, now);
  if (!latest) {
    await expireWindow(order.code, { force: true });
    return;
  }
  const current = order.assignment.personalDeadlineAt;
  if (current > latest) {
    await Order.updateOne({ _id: order._id, 'assignment.state': 'PERSONAL_WINDOW' }, { 'assignment.personalDeadlineAt': latest });
    await schedule(order.code, latest);
    await logEvent(order.code, 'deadline_recalculated', { actorType: 'system', note: latest.toISOString() });
  }
}

// ---------------------------------------------------------------- personal drivers

/** The seller's own drivers with whether each could take this pickup now. */
async function personalDrivers(shopId, order) {
  const settings = await getSettings();
  const links = await SellerDriverLink.find({ shop: shopId, status: 'active', driver: { $ne: null } });
  const drivers = await Driver.find({ _id: { $in: links.map((l) => l.driver) } });
  const byId = new Map(drivers.map((d) => [d.id, d]));
  const open = await openJobsByDriver(drivers.map((d) => d._id));
  const { day, slotLabel } = pickupWindow(order, settings);

  return links
    .map((link) => ({ link, driver: byId.get(String(link.driver)) }))
    .filter((row) => row.driver)
    .map(({ link, driver }) => {
      const reason = whyNot(driver, {
        open: open.get(driver.id) ?? [],
        day,
        slotLabel,
        maxActive: settings.assignment.maxActiveBookings,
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

/** Offers the pickup to one of the seller's own drivers. */
async function assignPersonal(order, shop, linkId) {
  assertWorkable(order);
  if (!PERSONAL_OK.includes(order.assignment.state)) {
    throw new HttpError(409, 'A driver already has this booking, or a broadcast is running.');
  }
  const settings = await getSettings();
  if (!settings.assignment.personalDriversEnabled) throw new HttpError(403, 'Personal drivers are switched off right now.');

  // Ownership comes from the seller's own links, never from the request.
  const rows = await personalDrivers(shop._id, order);
  const row = rows.find((r) => r.linkId === String(linkId));
  if (!row) throw new HttpError(404, 'Driver not found');
  if (!row.eligible) throw new HttpError(409, `${row.name} cannot take this booking: ${row.reason}.`);

  await assignDriver(order, row._driver, {
    personal: true,
    assignmentType: 'personal',
    shopId: shop._id,
    offerSeconds: settings.assignment.personalOfferMinutes * 60,
    by: { actor: 'seller', actorId: shop._id },
  });
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, 'assignment.state': { $in: PERSONAL_OK } },
    { 'assignment.state': 'PERSONAL_ASSIGNED', 'assignment.driverType': 'personal' },
    { returnDocument: 'after' },
  );
  const job = await Job.findOne({ orderId: order.code, type: 'pickup', current: true });
  await logEvent(order.code, 'personal_assigned', {
    job,
    driver: row._driver,
    from: order.assignment.state,
    to: 'PERSONAL_ASSIGNED',
    actorType: 'seller',
    actorId: shop._id,
  });
  return updated ?? order;
}

// ---------------------------------------------------------------- job changes

/** Puts the booking back in the seller's hands after a driver lets it go. */
async function reopen(code, note) {
  const order = await Order.findOne({ code });
  if (!order?.assignment?.state || order.cancelled || order.stage >= STAGE.PICKED_UP) return;
  const live = await Job.exists({ orderId: code, type: 'pickup', status: { $in: OPEN_JOB } });
  if (live) return;
  const deadline = order.assignment.personalDeadlineAt;
  const state = deadline && deadline > new Date() ? 'PERSONAL_WINDOW' : 'PERSONAL_ASSIGNMENT_EXPIRED';
  const moved = await Order.findOneAndUpdate(
    { _id: order._id, 'assignment.state': { $in: ['PERSONAL_ASSIGNED', 'DRIVER_ASSIGNED', 'BROADCASTING'] } },
    { 'assignment.state': state, $unset: { 'assignment.driverType': 1 } },
    { returnDocument: 'before' },
  );
  if (!moved) return;
  if (state === 'PERSONAL_WINDOW') await schedule(order.code, deadline);
  await logEvent(code, 'reopened', { from: moved.assignment.state, to: state, note });
}

/** Keeps the booking's assignment state in step with what a driver did. */
async function onJobChange(job) {
  if (job.type !== 'pickup' || !['personal', 'broadcast'].includes(job.assignmentType)) return;
  const actor = { job, driver: job.driver, actorType: 'driver', actorId: job.driver };

  if (job.status === 'assigned') {
    const moved = await Order.updateOne(
      { code: job.orderId, 'assignment.state': { $in: ['PERSONAL_ASSIGNED', 'BROADCASTING'] } },
      {
        'assignment.state': 'DRIVER_ASSIGNED',
        'assignment.driverType': job.assignmentType === 'personal' ? 'personal' : 'independent',
        'assignment.escalated': false,
      },
    );
    if (moved.modifiedCount) await logEvent(job.orderId, 'driver_accepted', { ...actor, to: 'DRIVER_ASSIGNED' });
  } else if (['declined', 'expired', 'missed', 'cancelled'].includes(job.status)) {
    await logEvent(job.orderId, `job_${job.status}`, actor);
    await reopen(job.orderId, `Driver ${job.status} the pickup`);
  }
}

// ---------------------------------------------------------------- views

/** What the seller sees for one booking. Never carries another seller's data. */
async function view(order, shop) {
  const settings = await getSettings();
  const now = new Date();
  const a = order.assignment;
  const window = pickupWindow(order, settings);
  const workable = !order.cancelled && legFor(order) === 'pickup' && order.stage <= STAGE.BOOKED;
  const latest = workable ? latestDeadline(order, settings, now) : null;
  const roomMinutes = latest ? Math.floor((latest.getTime() - now.getTime()) / MINUTE) : 0;
  const drivers = workable && PERSONAL_OK.includes(a.state) ? await personalDrivers(shop._id, order) : [];
  const broadcast = workable ? await require('./broadcast').sellerView(order, settings) : null;
  const job = await Job.findOne({ orderId: order.code, type: 'pickup', current: true, status: { $in: OPEN_JOB } }).populate(
    'driver',
    'name',
  );

  return {
    state: a.state,
    serverNow: now,
    estimatedMinutes: a.estimatedMinutes ?? null,
    deadlineAt: a.personalDeadlineAt ?? null,
    defaultMinutes: Math.min(settings.assignment.personalMinutesDefault, Math.max(roomMinutes, 1)),
    longestMinutes: Math.max(Math.min(settings.assignment.personalMinutesMax, roomMinutes), 0),
    pickup: { day: window.day, slotLabel: window.slotLabel, startAt: window.startAt },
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

module.exports = {
  OPEN_STATES,
  PERSONAL_OK,
  schedule,
  logEvent,
  pickupWindow,
  latestDeadline,
  setEstimate,
  recalculate,
  personalDrivers,
  assignPersonal,
  onJobChange,
  reopen,
  expireWindow,
  cancelFor,
  runDueTasks,
  reconcile,
  tick,
  startAssignmentScheduler,
  view,
};
