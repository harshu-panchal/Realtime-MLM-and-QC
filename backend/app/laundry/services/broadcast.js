/**
 * Zone broadcast: once a seller's own-driver window has ended, the seller can ask
 * every eligible independent driver in the zone to take the trip: the pickup, or
 * the return delivery (`leg`). The first driver to accept gets it; the claim is
 * one atomic database update, so two drivers can never both win.
 */
import mongoose from 'mongoose';
import { Order } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { Driver } from '../models/Driver.js';
import { Zone } from '../models/Zone.js';
import { Shop } from '../models/Shop.js';
import { SellerDriverLink } from '../models/SellerDriverLink.js';
import { ZoneBroadcast as Broadcast, ZoneBroadcastResponse as BroadcastResponse } from '../models/ZoneBroadcast.js';
import { AssignmentTask } from '../models/AssignmentTask.js';
import { getSettings } from '../models/Settings.js';
import { HttpError } from '../utils/http.js';
import { straightLineKm, estimateRoadKm, tripDistance, hasPoint } from './distance.js';
import { rulesFor } from './zones.js';
import { driverPay } from './billing.js';
import { openJobsByDriver, whyNot } from './driverEligibility.js';
import * as assignment from './assignment.js';
import { LEGS, TASKS, taskType, stateOf } from './assignment.js';
import { legPlace } from './logistics.js';
import { legFor, assignDriver, syncFromJob } from './orders.js';
import * as __notifier from './notifier.js';

const STARTABLE = ['PERSONAL_ASSIGNMENT_EXPIRED', 'BROADCAST_FAILED'];
const STUCK_CLAIM_MS = 60_000;
// Slightly wider than live map tracking so backgrounded tabs do not drop online zone drivers mid-flow.
const BROADCAST_LOCATION_MS = 15 * 60 * 1000;
const BATCH = 100;

const path = (leg, key) => `${LEGS[leg].field}.${key}`;
const gone = () => new HttpError(409, 'This booking has already been assigned to another driver.');
const legOf = (broadcast) => broadcast.tripType ?? 'pickup';

/** Where a driver starts the trip: the customer for a pickup, the shop for a delivery. */
const startPoint = (order, leg) => (leg === 'pickup' ? legPlace(order, 'pickup').location : order.shop);

/** What the trip would pay a driver, or why it cannot be worked out yet. */
async function estimateTrip(order, settings, leg = 'pickup') {
  const zone = order.zone?.id ? await Zone.findById(order.zone.id) : null;
  const { billing } = rulesFor(settings, zone, order.shop);
  if (!billing.driver[`${leg}PerKm`]) {
    return { ready: false, message: `Set the ${leg} rate per km in Fees, GST & commission first.` };
  }
  const distance = await tripDistance(billing.shop, legPlace(order, leg)).catch(() => null);
  if (distance?.km == null) return { ready: false, message: `The ${LEGS[leg].noun} distance could not be measured.` };
  const km = Math.max(distance.km, 0.1);
  return { ready: true, km, earning: driverPay(billing, leg, km).net };
}

/**
 * Independent drivers who could take this trip right now. Online alone is not
 * enough: they must be verified, free at that time, near enough, and not have
 * turned this booking down before.
 */
async function eligibleDrivers(order, settings, leg = 'pickup') {
  const rules = settings.assignment;
  const now = Date.now();
  // Turning down the pickup says nothing about the return, so only this trip's answers count.
  const asked = await Broadcast.find({ orderCode: order.code, tripType: leg }).distinct('_id');
  const rejected = new Set(
    (await BroadcastResponse.find({ broadcast: { $in: asked }, action: 'rejected' }).select('driver')).map((r) =>
      String(r.driver),
    ),
  );
  // A driver who is any seller's own (active link, to any shop) is never
  // offered an independent broadcast: that priority is theirs alone.
  const sellerOwned = new Set(
    (await SellerDriverLink.find({ status: 'active', driver: { $ne: null } }).select('driver')).map((l) => String(l.driver)),
  );
  const candidates = (
    await Driver.find({
      status: 'approved',
      online: true,
      laundryEnabled: { $ne: false },
      'location.at': { $gt: new Date(now - BROADCAST_LOCATION_MS) },
    })
  ).filter((driver) => !sellerOwned.has(driver.id));
  const open = await openJobsByDriver(candidates.map((d) => d._id));
  const { day, slotLabel } = assignment.tripWindow(order, settings, leg);
  const zoneId = order.zone?.id ? String(order.zone.id) : null;
  const start = startPoint(order, leg);

  return candidates.filter((driver) => {
    if (rejected.has(driver.id)) return false;
    if (
      whyNot(driver, { open: open.get(driver.id) ?? [], day, slotLabel, maxActive: rules.maxActiveBookings, leg })
    ) {
      return false;
    }
    // A driver with no zones listed works anywhere. Adjacent zones relax the match.
    if (rules.zoneMatching && zoneId && !rules.adjacentZones && driver.serviceZones.length) {
      if (!driver.serviceZones.some((z) => String(z) === zoneId)) return false;
    }
    if (hasPoint(start) && hasPoint(driver.location)) {
      if (straightLineKm(start, driver.location) > rules.maxBroadcastRadiusKm) return false;
    }
    return true;
  });
}

const closeTask = (code, type) =>
  AssignmentTask.updateOne(
    { key: `${type}:${code}`, status: { $in: ['pending', 'running'] } },
    { status: 'cancelled', doneAt: new Date() },
  );

// ---------------------------------------------------------------- start

/** Starts a broadcast. Asking again while one is running returns that one. */
async function start(order, shop, { system = false, leg = 'pickup' } = {}) {
  assignment.assertWorkable(order, leg);
  const a = () => stateOf(order, leg);
  // A window whose deadline has just passed may not have been closed yet.
  if (a().state === 'PERSONAL_WINDOW' && a().personalDeadlineAt <= new Date()) {
    await assignment.expireWindow(order.code, { leg });
    order = await Order.findById(order._id);
  }

  const running = await Broadcast.findOne({ orderCode: order.code, tripType: leg, status: 'active' });
  if (running) return { broadcast: running, created: false };

  const settings = await getSettings();
  const rules = settings.assignment;
  if (!rules.independentDriversEnabled) throw new HttpError(403, 'Broadcasting to drivers is switched off right now.');
  if (!STARTABLE.includes(a().state)) {
    throw new HttpError(
      409,
      a().state === 'BROADCASTING'
        ? 'A broadcast is already running.'
        : ['PERSONAL_ASSIGNED', 'DRIVER_ASSIGNED'].includes(a().state)
          ? 'A driver already has this booking.'
          : 'You can broadcast once your own driver time has ended.',
    );
  }
  if (a().broadcastCount >= 1 + rules.maxBroadcastRetries) {
    throw new HttpError(409, 'No more broadcast attempts are left. Contact support for help.');
  }

  const trip = await estimateTrip(order, settings, leg);
  if (!trip.ready) throw new HttpError(409, trip.message);
  const targets = await eligibleDrivers(order, settings, leg);
  if (!targets.length) {
    throw new HttpError(409, 'No eligible driver is online in this zone right now. Try again in a few minutes.');
  }

  // The one-active-broadcast-per-trip index is the lock: only one request can create it.
  let broadcast;
  try {
    broadcast = await Broadcast.create({
      orderCode: order.code,
      shop: order.shop.id,
      zone: order.zone?.id ?? null,
      zoneName: order.zone?.name ?? '',
      tripType: leg,
      attempt: (a().broadcastCount ?? 0) + 1,
      expiresAt: new Date(Date.now() + rules.broadcastSeconds * 1000),
      targets: targets.map((d) => d._id),
      estimatedEarning: trip.earning,
      distanceKm: trip.km,
      startedBy: system ? 'system' : String(shop?._id ?? ''),
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    return {
      broadcast: await Broadcast.findOne({ orderCode: order.code, tripType: leg, status: 'active' }),
      created: false,
    };
  }

  const claimed = await Order.findOneAndUpdate(
    { _id: order._id, cancelled: false, stage: LEGS[leg].stage, [path(leg, 'state')]: { $in: STARTABLE } },
    { [path(leg, 'state')]: 'BROADCASTING', $inc: { [path(leg, 'broadcastCount')]: 1 } },
    { returnDocument: 'after' },
  );
  if (!claimed) {
    // The booking changed while this was being set up. Nothing was announced yet.
    await Broadcast.deleteOne({ _id: broadcast._id, status: 'active' });
    throw new HttpError(409, 'This booking has changed. Refresh and try again.');
  }

  await assignment.schedule(order.code, broadcast.expiresAt, taskType(leg, 'expiry'));
  await closeTask(order.code, taskType(leg, 'escalate'));
  await assignment.logEvent(order.code, 'broadcast_started', {
    broadcast,
    from: a().state,
    to: 'BROADCASTING',
    actorType: system ? 'system' : 'seller',
    actorId: shop?._id,
    note: `${targets.length} drivers, attempt ${broadcast.attempt}`,
    leg,
  });
  // A failed send is retried by the notifier's own sweep.
  await __notifier.announceBroadcasts().catch((err) => console.warn('Broadcast push failed:', err.message));
  return { broadcast, created: true };
}

/**
 * Starts a broadcast to zone drivers for many selected bookings' same trip at
 * once, in the same nearest-neighbour route order out from the shop as a
 * personal bulk assign (assignment.routeOrder): the closest trip address is
 * broadcast first, then whichever unbroadcast one is closest to that, and so
 * on by straight-line distance. Each booking is still asked independently,
 * exactly as `start` would do it alone; one booking failing (already taken,
 * cancelled, no eligible driver nearby, or its own-driver window still open)
 * never stops the rest.
 */
async function bulkBroadcast(shop, codes, leg = 'pickup') {
  const uniqueCodes = [...new Set(codes)];
  if (!uniqueCodes.length) throw new HttpError(400, 'Choose at least one booking');
  if (uniqueCodes.length > 50) throw new HttpError(400, 'Broadcast at most 50 bookings at once');

  const orders = await Order.find({ code: { $in: uniqueCodes }, 'shop.id': shop._id });
  const byCode = new Map(orders.map((o) => [o.code, o]));
  const found = uniqueCodes.map((code) => byCode.get(code)).filter(Boolean);
  const ordered = assignment.routeOrder(shop.location, found, leg);

  const results = uniqueCodes.filter((code) => !byCode.has(code)).map((code) => ({ code, ok: false, error: 'Order not found' }));
  for (const order of ordered) {
    try {
      await start(order, shop, { leg });
      results.push({ code: order.code, ok: true });
    } catch (err) {
      results.push({ code: order.code, ok: false, error: err.message });
    }
  }
  return { route: ordered.map((o) => o.code), results };
}

/** For the scheduler: starts a broadcast for the order's own shop. */
async function startFor(code, leg = 'pickup') {
  const order = await Order.findOne({ code });
  const shop = order?.shop?.id ? await Shop.findById(order.shop.id) : null;
  if (order && shop) await start(order, shop, { system: true, leg });
}

/**
 * Automatically asks only the seller's own eligible drivers, with priority,
 * before any independent driver is asked. Reuses the `PERSONAL_WINDOW` state
 * and its deadline task, so the existing timer/expiry plumbing (and a seller's
 * manual `assignPersonal` override while it is open) both keep working as is.
 * Returns the broadcast, or null if there was nothing to ask (the caller
 * should then move straight on to an independent broadcast).
 */
async function startPersonal(order, shop, leg = 'pickup') {
  const a = stateOf(order, leg);
  if (a?.state !== 'AWAITING_ESTIMATE') return null;
  const settings = await getSettings();
  if (!settings.assignment.personalDriversEnabled) return null;

  const rows = (await assignment.personalDrivers(shop._id, order, leg)).filter((r) => r.eligible);
  if (!rows.length) return null;

  const minutes = shop.driverPricing?.priorityWaitMinutes ?? settings.assignment.personalOfferMinutes;
  const now = new Date();
  const deadline = new Date(now.getTime() + minutes * 60_000);

  let broadcast;
  try {
    broadcast = await Broadcast.create({
      orderCode: order.code,
      shop: order.shop.id,
      zone: order.zone?.id ?? null,
      zoneName: order.zone?.name ?? '',
      tripType: leg,
      scope: 'seller',
      attempt: 1,
      expiresAt: deadline,
      targets: rows.map((r) => r._driver._id),
      startedBy: 'system',
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    return null; // one is already running for this trip
  }

  const claimed = await Order.findOneAndUpdate(
    { _id: order._id, cancelled: false, stage: LEGS[leg].stage, [path(leg, 'state')]: 'AWAITING_ESTIMATE' },
    {
      [path(leg, 'state')]: 'PERSONAL_WINDOW',
      [path(leg, 'estimatedMinutes')]: minutes,
      [path(leg, 'estimateSetAt')]: now,
      [path(leg, 'personalDeadlineAt')]: deadline,
    },
    { returnDocument: 'after' },
  );
  if (!claimed) {
    await Broadcast.deleteOne({ _id: broadcast._id, status: 'active' });
    return null;
  }

  await assignment.schedule(order.code, deadline, taskType(leg, 'deadline'));
  await assignment.logEvent(order.code, 'personal_broadcast_started', {
    broadcast,
    from: 'AWAITING_ESTIMATE',
    to: 'PERSONAL_WINDOW',
    actorType: 'system',
    note: `${rows.length} of the seller's own drivers, ${minutes} min`,
    leg,
  });
  await __notifier.announceBroadcasts().catch((err) => console.warn('Broadcast push failed:', err.message));
  return broadcast;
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
  const missingShopIds = [
    ...new Set(
      open
        .filter((b) => b.shop && !hasPoint(byCode.get(b.orderCode)?.shop))
        .map((b) => String(b.shop)),
    ),
  ];
  const shopDocs = missingShopIds.length
    ? await Shop.find({ _id: { $in: missingShopIds } }).select('name location')
    : [];
  const shopById = new Map(shopDocs.map((s) => [String(s._id), s]));
  const mine = (await openJobsByDriver([driver._id])).get(driver.id) ?? [];

  const requests = [];
  for (const b of open) {
    const order = byCode.get(b.orderCode);
    if (!order || answered.has(b.id)) continue;
    const leg = legOf(b);
    const window = assignment.tripWindow(order, settings, leg);
    const maxActive = settings.assignment.maxActiveBookings;
    if (whyNot(driver, { open: mine, day: window.day, slotLabel: window.slotLabel, maxActive, leg })) continue;
    const fallbackShop = !hasPoint(order.shop) && b.shop ? shopById.get(String(b.shop)) : null;
    const shopName = order.shop?.name || fallbackShop?.name || '';
    const shopLocation = hasPoint(order.shop)
      ? { lat: order.shop.lat, lng: order.shop.lng }
      : hasPoint(fallbackShop?.location)
        ? { lat: fallbackShop.location.lat, lng: fallbackShop.location.lng }
        : null;
    const start = leg === 'pickup' ? legPlace(order, 'pickup').location : (shopLocation ?? startPoint(order, leg));
    const when = { day: window.day, slotLabel: window.slotLabel, startAt: window.startAt };
    requests.push({
      id: b.id,
      booking: order.code,
      tripType: leg === 'pickup' ? 'PICKUP' : 'RETURN',
      tripLabel: leg === 'pickup' ? 'Pickup' : 'Return delivery',
      locality: legPlace(order, leg).area,
      zone: b.zoneName,
      shopName: shopName || null,
      shopLocation,
      shopDistanceKm: estimateRoadKm(driver.location, shopLocation),
      tripDistanceKm: b.distanceKm ?? null,
      // `pickup` is the trip's time, under the name the app used before return trips.
      pickup: when,
      trip: when,
      distanceKm: estimateRoadKm(driver.location, start),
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
    await expire(broadcast.orderCode, { force: true, reason: 'Every driver declined', leg: legOf(broadcast) });
  }
}

/** The first valid acceptance wins; everything after it is refused. */
async function accept(driver, id) {
  const broadcast = await findTargeted(driver, id);
  const leg = legOf(broadcast);
  const now = new Date();
  if (broadcast.status === 'accepted') throw gone();
  if (broadcast.status !== 'active' || broadcast.expiresAt <= now) {
    throw new HttpError(409, 'This request is no longer available');
  }

  // Checked again at the moment of accepting, not only when the request was sent.
  const settings = await getSettings();
  const fresh = await Driver.findById(driver._id);
  const order = await Order.findOne({ code: broadcast.orderCode });
  const stillOpen = (o) =>
    o && !o.cancelled && o.stage === LEGS[leg].stage && legFor(o) === leg;
  if (!stillOpen(order)) throw new HttpError(409, 'This request is no longer available');
  const window = assignment.tripWindow(order, settings, leg);
  const open = (await openJobsByDriver([driver._id])).get(driver.id) ?? [];
  const maxActive = settings.assignment.maxActiveBookings;
  const reason = whyNot(fresh, { open, day: window.day, slotLabel: window.slotLabel, maxActive, leg });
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
    const personal = broadcast.scope === 'seller';
    const requiredState = personal ? 'PERSONAL_WINDOW' : 'BROADCASTING';
    const latest = await Order.findById(order._id);
    if (!stillOpen(latest) || stateOf(latest, leg)?.state !== requiredState) {
      throw new HttpError(409, 'This request is no longer available');
    }
    await assignDriver(latest, fresh, {
      assignmentType: personal ? 'personal' : 'broadcast',
      personal,
      shopId: broadcast.shop,
    });
    const job = await Job.findOneAndUpdate(
      { orderId: broadcast.orderCode, type: leg, current: true, driver: driver._id, status: 'offered' },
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
    await closeTask(broadcast.orderCode, personal ? taskType(leg, 'deadline') : taskType(leg, 'expiry'));
    await closeTask(broadcast.orderCode, taskType(leg, 'escalate'));
    await assignment.logEvent(broadcast.orderCode, 'broadcast_accepted', {
      job,
      broadcast,
      driver,
      from: requiredState,
      to: 'DRIVER_ASSIGNED',
      actorType: 'driver',
      actorId: driver._id,
      leg,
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
async function expire(code, { force = false, reason = 'No driver accepted in time', now = new Date(), leg = 'pickup' } = {}) {
  const ended = await Broadcast.findOneAndUpdate(
    { orderCode: code, tripType: leg, status: 'active', ...(force ? {} : { expiresAt: { $lte: now } }) },
    { status: 'expired', closedAt: now, closeReason: reason },
    { returnDocument: 'after' },
  );
  if (!ended) return false;
  await Order.updateOne({ code, [path(leg, 'state')]: 'BROADCASTING' }, { [path(leg, 'state')]: 'BROADCAST_FAILED' });
  await closeTask(code, taskType(leg, 'expiry'));
  const { assignment: rules } = await getSettings();
  await assignment.schedule(code, new Date(now.getTime() + rules.escalationMinutes * 60_000), taskType(leg, 'escalate'));
  await assignment.logEvent(code, 'broadcast_expired', {
    broadcast: ended,
    from: 'BROADCASTING',
    to: 'BROADCAST_FAILED',
    note: reason,
    leg,
  });
  return true;
}

/** The seller stops a running broadcast, to use one of their own drivers instead. */
async function cancel(order, leg = 'pickup') {
  const ended = await Broadcast.findOneAndUpdate(
    { orderCode: order.code, tripType: leg, status: 'active' },
    { status: 'cancelled', closedAt: new Date(), closeReason: 'Cancelled by the seller' },
    { returnDocument: 'after' },
  );
  if (!ended) throw new HttpError(409, 'There is no running broadcast.');
  const fromState = ended.scope === 'seller' ? 'PERSONAL_WINDOW' : 'BROADCASTING';
  await Order.updateOne(
    { code: order.code, [path(leg, 'state')]: fromState },
    { [path(leg, 'state')]: 'PERSONAL_ASSIGNMENT_EXPIRED' },
  );
  await closeTask(order.code, ended.scope === 'seller' ? taskType(leg, 'deadline') : taskType(leg, 'expiry'));
  await assignment.logEvent(order.code, 'broadcast_cancelled', {
    broadcast: ended,
    actorType: 'seller',
    actorId: order.shop.id,
    leg,
  });
}

/** After a failed broadcast nobody took, the booking is flagged for an admin. */
async function escalate(code, leg = 'pickup') {
  const flagged = await Order.findOneAndUpdate(
    {
      code,
      cancelled: false,
      stage: LEGS[leg].stage,
      [path(leg, 'state')]: { $in: ['BROADCAST_FAILED', 'PERSONAL_ASSIGNMENT_EXPIRED'] },
      [path(leg, 'escalated')]: { $ne: true },
    },
    { [path(leg, 'escalated')]: true },
  );
  if (flagged) await assignment.logEvent(code, 'escalated', { note: `No driver took the ${LEGS[leg].noun}`, leg });
}

async function runTask(task) {
  const kind = TASKS[task.type];
  if (!kind) return;
  if (kind.kind === 'expiry') await expire(task.orderCode, { leg: kind.leg });
  else if (kind.kind === 'escalate') await escalate(task.orderCode, kind.leg);
}

/** Repairs what a crash or a lost task left half done. */
async function reconcile() {
  const now = new Date();
  const late = await Broadcast.find({ status: 'active', expiresAt: { $lte: now } }).select('orderCode tripType').limit(BATCH);
  for (const b of late) await expire(b.orderCode, { now, leg: legOf(b) });

  // A driver won the claim but the trip was never created.
  const stuck = await Broadcast.find({
    status: 'accepted',
    job: null,
    closedAt: { $lte: new Date(now.getTime() - STUCK_CLAIM_MS) },
  }).limit(BATCH);
  for (const b of stuck) {
    const leg = legOf(b);
    const moved = await Broadcast.updateOne({ _id: b._id, status: 'accepted', job: null }, { status: 'expired', closeReason: 'The driver was not assigned' });
    if (moved.modifiedCount) {
      await Order.updateOne({ code: b.orderCode, [path(leg, 'state')]: 'BROADCASTING' }, { [path(leg, 'state')]: 'BROADCAST_FAILED' });
      await assignment.logEvent(b.orderCode, 'broadcast_repaired', { broadcast: b, note: 'Claim without a trip', leg });
    }
  }

  for (const leg of Object.keys(LEGS)) {
    const orphaned = await Order.find({ cancelled: false, [path(leg, 'state')]: 'BROADCASTING' }).select('code').limit(BATCH);
    for (const { code } of orphaned) {
      if (!(await Broadcast.exists({ orderCode: code, tripType: leg, status: { $in: ['active', 'accepted'] } }))) {
        await Order.updateOne({ code, [path(leg, 'state')]: 'BROADCASTING' }, { [path(leg, 'state')]: 'BROADCAST_FAILED' });
      }
    }
  }
}

// ---------------------------------------------------------------- seller view

/** What the seller sees about broadcasting one trip: the preview, the live status and the history. */
async function sellerView(order, settings, leg = 'pickup') {
  const rules = settings.assignment;
  const a = stateOf(order, leg);
  const [running, last] = await Promise.all([
    Broadcast.findOne({ orderCode: order.code, tripType: leg, status: 'active' }),
    Broadcast.findOne({ orderCode: order.code, tripType: leg }).sort({ createdAt: -1 }),
  ]);
  const maxAttempts = 1 + rules.maxBroadcastRetries;
  const attemptsLeft = Math.max(maxAttempts - (a.broadcastCount ?? 0), 0);
  const startable = STARTABLE.includes(a.state) && !running && rules.independentDriversEnabled;

  let preview = null;
  if (startable && attemptsLeft) {
    const [targets, trip] = await Promise.all([eligibleDrivers(order, settings, leg), estimateTrip(order, settings, leg)]);
    preview = {
      eligibleDrivers: targets.length,
      zone: order.zone?.name ?? '',
      locality: legPlace(order, leg).area,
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

export { start, bulkBroadcast, startFor, startPersonal, accept, reject, cancel, expire, escalate, listForDriver, eligibleDrivers, estimateTrip, sellerView, runTask, reconcile };
