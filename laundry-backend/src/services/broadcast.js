/**
 * Zone broadcast: once a seller's own-driver window has ended, the seller can ask
 * every eligible independent driver in the zone to take the pickup. The first
 * driver to accept gets it; the claim is one atomic database update, so two
 * drivers can never both win.
 */
const mongoose = require('mongoose');
const { Order, STAGE } = require('../models/Order');
const { Job } = require('../models/Job');
const { Driver } = require('../models/Driver');
const { Zone } = require('../models/Zone');
const { Shop } = require('../models/Shop');
const { PushToken } = require('../models/PushToken');
const { ZoneBroadcast: Broadcast, ZoneBroadcastResponse: BroadcastResponse } = require('../models/ZoneBroadcast');
const { AssignmentTask } = require('../models/AssignmentTask');
const { getSettings } = require('../models/Settings');
const { HttpError } = require('../utils/http');
const { FRESH_MS } = require('./location');
const { straightLineKm, tripDistance, hasPoint } = require('./distance');
const { rulesFor } = require('./zones');
const { driverPay } = require('./billing');
const push = require('./push');
const { openJobsByDriver, whyNot } = require('./driverEligibility');
const assignment = require('./assignment');
const { legFor, assignDriver, syncFromJob } = require('./orders');

const EXPIRY_TASK = 'broadcast_expiry';
const ESCALATE_TASK = 'escalate';
const STARTABLE = ['PERSONAL_ASSIGNMENT_EXPIRED', 'BROADCAST_FAILED'];
const ROAD_FACTOR = 1.3;
const STUCK_CLAIM_MS = 60_000;
const BATCH = 100;

const gone = () => new HttpError(409, 'This booking has already been assigned to another driver.');

/** What a pickup would pay a driver, or why it cannot be worked out yet. */
async function estimateTrip(order, settings) {
  const zone = order.zone?.id ? await Zone.findById(order.zone.id) : null;
  const { billing } = rulesFor(settings, zone, order.shop);
  if (!billing.driver.pickupPerKm) {
    return { ready: false, message: 'Set the pickup rate per km in Fees, GST & commission first.' };
  }
  const distance = await tripDistance(billing.shop, order).catch(() => null);
  if (!distance?.km) return { ready: false, message: 'The pickup distance could not be measured.' };
  return { ready: true, km: distance.km, earning: driverPay(billing, 'pickup', distance.km).net };
}

/**
 * Independent drivers who could take this pickup right now. Online alone is not
 * enough: they must be verified, free at that time, near enough, and not have
 * turned this booking down before.
 */
async function eligibleDrivers(order, settings) {
  const rules = settings.assignment;
  const now = Date.now();
  const rejected = new Set(
    (await BroadcastResponse.find({ orderCode: order.code, action: 'rejected' }).select('driver')).map((r) =>
      String(r.driver),
    ),
  );
  const candidates = await Driver.find({
    status: 'approved',
    online: true,
    laundryEnabled: { $ne: false },
    'location.at': { $gt: new Date(now - FRESH_MS) },
  });
  const open = await openJobsByDriver(candidates.map((d) => d._id));
  const { day, slotLabel } = assignment.pickupWindow(order, settings);
  const zoneId = order.zone?.id ? String(order.zone.id) : null;

  let eligible = candidates.filter((driver) => {
    if (rejected.has(driver.id)) return false;
    if (
      whyNot(driver, { open: open.get(driver.id) ?? [], day, slotLabel, maxActive: rules.maxActiveBookings })
    ) {
      return false;
    }
    // A driver with no zones listed works anywhere. Adjacent zones relax the match.
    if (rules.zoneMatching && zoneId && !rules.adjacentZones && driver.serviceZones.length) {
      if (!driver.serviceZones.some((z) => String(z) === zoneId)) return false;
    }
    if (hasPoint(order.location) && hasPoint(driver.location)) {
      if (straightLineKm(order.location, driver.location) > rules.maxBroadcastRadiusKm) return false;
    }
    return true;
  });

  // Where push is set up, a driver with no device cannot hear about the request.
  if (push.isConfigured() && eligible.length) {
    const reachable = new Set(
      (await PushToken.distinct('owner', { audience: 'driver', owner: { $in: eligible.map((d) => d._id) } })).map(String),
    );
    eligible = eligible.filter((driver) => reachable.has(driver.id));
  }
  return eligible;
}

const closeTask = (code, type) =>
  AssignmentTask.updateOne(
    { key: `${type}:${code}`, status: { $in: ['pending', 'running'] } },
    { status: 'cancelled', doneAt: new Date() },
  );

// ---------------------------------------------------------------- start

/** Starts a broadcast. Asking again while one is running returns that one. */
async function start(order, shop, { system = false } = {}) {
  if (!order.assignment?.state) throw new HttpError(409, 'This booking does not use seller assignment');
  if (order.cancelled) throw new HttpError(409, 'This booking is cancelled');
  if (legFor(order) !== 'pickup' || order.stage > STAGE.BOOKED) {
    throw new HttpError(409, 'The pickup for this booking is already arranged');
  }
  // A window whose deadline has just passed may not have been closed yet.
  if (order.assignment.state === 'PERSONAL_WINDOW' && order.assignment.personalDeadlineAt <= new Date()) {
    await assignment.expireWindow(order.code);
    order = await Order.findById(order._id);
  }

  const running = await Broadcast.findOne({ orderCode: order.code, status: 'active' });
  if (running) return { broadcast: running, created: false };

  const settings = await getSettings();
  const rules = settings.assignment;
  if (!rules.independentDriversEnabled) throw new HttpError(403, 'Broadcasting to drivers is switched off right now.');
  if (!STARTABLE.includes(order.assignment.state)) {
    throw new HttpError(
      409,
      order.assignment.state === 'BROADCASTING'
        ? 'A broadcast is already running.'
        : ['PERSONAL_ASSIGNED', 'DRIVER_ASSIGNED'].includes(order.assignment.state)
          ? 'A driver already has this booking.'
          : 'You can broadcast once your own driver time has ended.',
    );
  }
  if (order.assignment.broadcastCount >= 1 + rules.maxBroadcastRetries) {
    throw new HttpError(409, 'No more broadcast attempts are left. Contact support for help.');
  }

  const trip = await estimateTrip(order, settings);
  if (!trip.ready) throw new HttpError(409, trip.message);
  const targets = await eligibleDrivers(order, settings);
  if (!targets.length) {
    throw new HttpError(409, 'No eligible driver is online in this zone right now. Try again in a few minutes.');
  }

  // The one-active-broadcast index is the lock: only one request can create it.
  let broadcast;
  try {
    broadcast = await Broadcast.create({
      orderCode: order.code,
      shop: order.shop.id,
      zone: order.zone?.id ?? null,
      zoneName: order.zone?.name ?? '',
      attempt: (order.assignment.broadcastCount ?? 0) + 1,
      expiresAt: new Date(Date.now() + rules.broadcastSeconds * 1000),
      targets: targets.map((d) => d._id),
      estimatedEarning: trip.earning,
      distanceKm: trip.km,
      startedBy: system ? 'system' : String(shop?._id ?? ''),
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    return { broadcast: await Broadcast.findOne({ orderCode: order.code, status: 'active' }), created: false };
  }

  const claimed = await Order.findOneAndUpdate(
    { _id: order._id, cancelled: false, stage: STAGE.BOOKED, 'assignment.state': { $in: STARTABLE } },
    { 'assignment.state': 'BROADCASTING', $inc: { 'assignment.broadcastCount': 1 } },
    { returnDocument: 'after' },
  );
  if (!claimed) {
    // The booking changed while this was being set up. Nothing was announced yet.
    await Broadcast.deleteOne({ _id: broadcast._id, status: 'active' });
    throw new HttpError(409, 'This booking has changed. Refresh and try again.');
  }

  await assignment.schedule(order.code, broadcast.expiresAt, EXPIRY_TASK);
  await closeTask(order.code, ESCALATE_TASK);
  await assignment.logEvent(order.code, 'broadcast_started', {
    broadcast,
    from: order.assignment.state,
    to: 'BROADCASTING',
    actorType: system ? 'system' : 'seller',
    actorId: shop?._id,
    note: `${targets.length} drivers, attempt ${broadcast.attempt}`,
  });
  // A failed send is retried by the notifier's own sweep.
  await require('./notifier').announceBroadcasts().catch((err) => console.warn('Broadcast push failed:', err.message));
  return { broadcast, created: true };
}

/** For the scheduler: starts a broadcast for the order's own shop. */
async function startFor(code) {
  const order = await Order.findOne({ code });
  const shop = order?.shop?.id ? await Shop.findById(order.shop.id) : null;
  if (order && shop) await start(order, shop, { system: true });
}

// ---------------------------------------------------------------- driver side

/** One driver's open requests. Carries nothing that identifies the customer. */
async function listForDriver(driver) {
  const now = new Date();
  if (driver.status !== 'approved' || !driver.online) return { serverNow: now, requests: [] };
  const settings = await getSettings();
  const open = await Broadcast.find({ status: 'active', expiresAt: { $gt: now }, targets: driver._id });
  if (!open.length) return { serverNow: now, requests: [] };

  const answered = new Set(
    (await BroadcastResponse.find({ broadcast: { $in: open.map((b) => b._id) }, driver: driver._id }).select('broadcast')).map((r) =>
      String(r.broadcast),
    ),
  );
  const orders = await Order.find({ code: { $in: open.map((b) => b.orderCode) } });
  const byCode = new Map(orders.map((o) => [o.code, o]));
  const mine = (await openJobsByDriver([driver._id])).get(driver.id) ?? [];

  const requests = [];
  for (const b of open) {
    const order = byCode.get(b.orderCode);
    if (!order || answered.has(b.id)) continue;
    const window = assignment.pickupWindow(order, settings);
    if (whyNot(driver, { open: mine, day: window.day, slotLabel: window.slotLabel, maxActive: settings.assignment.maxActiveBookings })) {
      continue;
    }
    requests.push({
      id: b.id,
      booking: order.code,
      locality: order.area,
      zone: b.zoneName,
      pickup: { day: window.day, slotLabel: window.slotLabel, startAt: window.startAt },
      distanceKm:
        hasPoint(order.location) && hasPoint(driver.location)
          ? Math.round(straightLineKm(driver.location, order.location) * ROAD_FACTOR * 10) / 10
          : null,
      estimatedEarning: b.estimatedEarning,
      expiresAt: b.expiresAt,
    });
  }
  return { serverNow: now, requests };
}

async function findTargeted(driver, id) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Request not found');
  const broadcast = await Broadcast.findOne({ _id: id, targets: driver._id });
  if (!broadcast) throw new HttpError(404, 'Request not found');
  return broadcast;
}

async function reject(driver, id) {
  const broadcast = await findTargeted(driver, id);
  if (broadcast.status !== 'active' || broadcast.expiresAt <= new Date()) {
    throw new HttpError(409, 'This request is no longer available');
  }
  try {
    await BroadcastResponse.create({ broadcast: broadcast._id, orderCode: broadcast.orderCode, driver: driver._id, action: 'rejected' });
  } catch (err) {
    if (err.code !== 11000) throw err;
  }
  const declined = await BroadcastResponse.countDocuments({ broadcast: broadcast._id, action: 'rejected' });
  if (declined >= broadcast.targets.length) {
    await expire(broadcast.orderCode, { force: true, reason: 'Every driver declined' });
  }
}

/** The first valid acceptance wins; everything after it is refused. */
async function accept(driver, id) {
  const broadcast = await findTargeted(driver, id);
  const now = new Date();
  if (broadcast.status === 'accepted') throw gone();
  if (broadcast.status !== 'active' || broadcast.expiresAt <= now) {
    throw new HttpError(409, 'This request is no longer available');
  }

  // Checked again at the moment of accepting, not only when the request was sent.
  const settings = await getSettings();
  const fresh = await Driver.findById(driver._id);
  const order = await Order.findOne({ code: broadcast.orderCode });
  if (!order || order.cancelled || order.stage > STAGE.BOOKED) throw new HttpError(409, 'This request is no longer available');
  const window = assignment.pickupWindow(order, settings);
  const open = (await openJobsByDriver([driver._id])).get(driver.id) ?? [];
  const reason = whyNot(fresh, { open, day: window.day, slotLabel: window.slotLabel, maxActive: settings.assignment.maxActiveBookings });
  if (reason) throw new HttpError(409, `You cannot take this booking: ${reason.toLowerCase()}.`);

  const won = await Broadcast.findOneAndUpdate(
    { _id: broadcast._id, status: 'active', acceptedDriver: null, expiresAt: { $gt: now }, targets: driver._id },
    { status: 'accepted', acceptedDriver: driver._id, closedAt: now },
    { returnDocument: 'after' },
  );
  if (!won) {
    await BroadcastResponse.updateOne(
      { broadcast: broadcast._id, driver: driver._id },
      { $setOnInsert: { orderCode: broadcast.orderCode, action: 'lost', at: now } },
      { upsert: true },
    );
    throw gone();
  }

  try {
    const latest = await Order.findById(order._id);
    if (latest.cancelled || latest.stage > STAGE.BOOKED || latest.assignment?.state !== 'BROADCASTING') {
      throw new HttpError(409, 'This request is no longer available');
    }
    await assignDriver(latest, fresh, { assignmentType: 'broadcast', shopId: broadcast.shop });
    const job = await Job.findOneAndUpdate(
      { orderId: broadcast.orderCode, type: 'pickup', current: true, driver: driver._id, status: 'offered' },
      { status: 'assigned', acceptedAt: new Date(), broadcast: broadcast._id },
      { returnDocument: 'after' },
    );
    if (!job) throw new HttpError(409, 'Another change was just made. Try again.');
    await Broadcast.updateOne({ _id: broadcast._id }, { job: job._id });
    await syncFromJob(job);
    await BroadcastResponse.updateOne(
      { broadcast: broadcast._id, driver: driver._id },
      { $setOnInsert: { orderCode: broadcast.orderCode, action: 'accepted', at: new Date() } },
      { upsert: true },
    );
    await closeTask(broadcast.orderCode, EXPIRY_TASK);
    await closeTask(broadcast.orderCode, ESCALATE_TASK);
    await assignment.logEvent(broadcast.orderCode, 'broadcast_accepted', {
      job,
      broadcast,
      driver,
      from: 'BROADCASTING',
      to: 'DRIVER_ASSIGNED',
      actorType: 'driver',
      actorId: driver._id,
    });
    return job;
  } catch (err) {
    // Nothing was assigned, so the request goes back to the other drivers.
    await Broadcast.updateOne(
      { _id: broadcast._id, acceptedDriver: driver._id, job: null },
      { status: 'active', acceptedDriver: null, $unset: { closedAt: 1 } },
    );
    throw err;
  }
}

// ---------------------------------------------------------------- ending

/** Ends a broadcast nobody took. Safe to run any number of times. */
async function expire(code, { force = false, reason = 'No driver accepted in time', now = new Date() } = {}) {
  const ended = await Broadcast.findOneAndUpdate(
    { orderCode: code, status: 'active', ...(force ? {} : { expiresAt: { $lte: now } }) },
    { status: 'expired', closedAt: now, closeReason: reason },
    { returnDocument: 'after' },
  );
  if (!ended) return false;
  await Order.updateOne({ code, 'assignment.state': 'BROADCASTING' }, { 'assignment.state': 'BROADCAST_FAILED' });
  await closeTask(code, EXPIRY_TASK);
  const { assignment: rules } = await getSettings();
  await assignment.schedule(code, new Date(now.getTime() + rules.escalationMinutes * 60_000), ESCALATE_TASK);
  await assignment.logEvent(code, 'broadcast_expired', { broadcast: ended, from: 'BROADCASTING', to: 'BROADCAST_FAILED', note: reason });
  return true;
}

/** The seller stops a running broadcast, to use one of their own drivers instead. */
async function cancel(order) {
  const ended = await Broadcast.findOneAndUpdate(
    { orderCode: order.code, status: 'active' },
    { status: 'cancelled', closedAt: new Date(), closeReason: 'Cancelled by the seller' },
    { returnDocument: 'after' },
  );
  if (!ended) throw new HttpError(409, 'There is no running broadcast.');
  await Order.updateOne({ code: order.code, 'assignment.state': 'BROADCASTING' }, { 'assignment.state': 'PERSONAL_ASSIGNMENT_EXPIRED' });
  await closeTask(order.code, EXPIRY_TASK);
  await assignment.logEvent(order.code, 'broadcast_cancelled', { broadcast: ended, actorType: 'seller', actorId: order.shop.id });
}

/** After a failed broadcast nobody took, the booking is flagged for an admin. */
async function escalate(code) {
  const flagged = await Order.findOneAndUpdate(
    {
      code,
      cancelled: false,
      stage: STAGE.BOOKED,
      'assignment.state': { $in: ['BROADCAST_FAILED', 'PERSONAL_ASSIGNMENT_EXPIRED'] },
      'assignment.escalated': { $ne: true },
    },
    { 'assignment.escalated': true },
  );
  if (flagged) await assignment.logEvent(code, 'escalated', { note: 'No driver took the booking' });
}

async function runTask(task) {
  if (task.type === EXPIRY_TASK) await expire(task.orderCode);
  else if (task.type === ESCALATE_TASK) await escalate(task.orderCode);
}

/** Repairs what a crash or a lost task left half done. */
async function reconcile() {
  const now = new Date();
  const late = await Broadcast.find({ status: 'active', expiresAt: { $lte: now } }).select('orderCode').limit(BATCH);
  for (const { orderCode } of late) await expire(orderCode, { now });

  // A driver won the claim but the trip was never created.
  const stuck = await Broadcast.find({
    status: 'accepted',
    job: null,
    closedAt: { $lte: new Date(now.getTime() - STUCK_CLAIM_MS) },
  }).limit(BATCH);
  for (const b of stuck) {
    const moved = await Broadcast.updateOne({ _id: b._id, status: 'accepted', job: null }, { status: 'expired', closeReason: 'The driver was not assigned' });
    if (moved.modifiedCount) {
      await Order.updateOne({ code: b.orderCode, 'assignment.state': 'BROADCASTING' }, { 'assignment.state': 'BROADCAST_FAILED' });
      await assignment.logEvent(b.orderCode, 'broadcast_repaired', { broadcast: b, note: 'Claim without a trip' });
    }
  }

  const orphaned = await Order.find({ cancelled: false, 'assignment.state': 'BROADCASTING' }).select('code').limit(BATCH);
  for (const { code } of orphaned) {
    if (!(await Broadcast.exists({ orderCode: code, status: { $in: ['active', 'accepted'] } }))) {
      await Order.updateOne({ code, 'assignment.state': 'BROADCASTING' }, { 'assignment.state': 'BROADCAST_FAILED' });
    }
  }
}

// ---------------------------------------------------------------- seller view

/** What the seller sees about broadcasting: the preview, the live status and the history. */
async function sellerView(order, settings) {
  const rules = settings.assignment;
  const a = order.assignment;
  const [running, last] = await Promise.all([
    Broadcast.findOne({ orderCode: order.code, status: 'active' }),
    Broadcast.findOne({ orderCode: order.code }).sort({ createdAt: -1 }),
  ]);
  const maxAttempts = 1 + rules.maxBroadcastRetries;
  const attemptsLeft = Math.max(maxAttempts - (a.broadcastCount ?? 0), 0);
  const startable = STARTABLE.includes(a.state) && !running && rules.independentDriversEnabled;

  let preview = null;
  if (startable && attemptsLeft) {
    const [targets, trip] = await Promise.all([eligibleDrivers(order, settings), estimateTrip(order, settings)]);
    preview = {
      eligibleDrivers: targets.length,
      zone: order.zone?.name ?? '',
      locality: order.area,
      distanceKm: trip.ready ? trip.km : null,
      estimatedEarning: trip.ready ? trip.earning : null,
      problem: trip.ready ? null : trip.message,
    };
  }
  const view = (b) =>
    b && {
      id: b.id,
      status: b.status,
      attempt: b.attempt,
      startedAt: b.startedAt,
      expiresAt: b.expiresAt,
      drivers: b.targets.length,
      closeReason: b.closeReason || null,
    };
  const rejected = running ? await BroadcastResponse.countDocuments({ broadcast: running._id, action: 'rejected' }) : 0;

  return {
    // The button is on whenever a broadcast is allowed; the preview says how many drivers
    // would be asked, or what is missing, and starting explains it if nobody can be asked.
    canStart: startable && attemptsLeft > 0,
    canCancel: Boolean(running),
    attemptsLeft,
    maxAttempts,
    escalated: Boolean(a.escalated),
    preview,
    current: view(running) && { ...view(running), declined: rejected },
    last: running ? null : view(last),
  };
}

module.exports = {
  start,
  startFor,
  accept,
  reject,
  cancel,
  expire,
  escalate,
  listForDriver,
  eligibleDrivers,
  estimateTrip,
  sellerView,
  runTask,
  reconcile,
};
