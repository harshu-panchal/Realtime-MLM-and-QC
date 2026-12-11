/**
 * Offers each trip to the nearest driver by live location. An order in a zone
 * goes only to a driver standing in that zone; an order without one goes to a
 * driver within the search radius. If they
 * decline or do not answer in time, the next nearest is asked.
 */
import { Order, STAGE } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { Driver } from '../models/Driver.js';
import { Zone } from '../models/Zone.js';
import { getSettings } from '../models/Settings.js';
import { OPEN_JOB, legFor, assignDriver, syncFromJob, noDriverReason } from './orders.js';
import { legPlace } from './logistics.js';
import { contains, rulesFor } from './zones.js';
import { hasPoint, straightLineKm } from './distance.js';
import { licenceExpiry } from './verification.js';
import { FRESH_MS } from './location.js';
import { atTime } from '../utils/time.js';
import { HttpError } from '../utils/http.js';

const TICK_MS = 10_000;
const MAX_OPEN_JOBS = 5;
// A driver who let a request time out is asked again after this long.
const RETRY_AFTER_MS = 10 * 60 * 1000;
const BATCH = 200;
// Deliveries are due in the evening, so their search is timed from the afternoon.
const DELIVERY_FROM = '15:00';

/** Drivers who could be offered a trip now, with their workload. */
async function availableDrivers() {
  const [drivers, open] = await Promise.all([
    Driver.find({
      status: 'approved',
      online: true,
      'location.at': { $gt: new Date(Date.now() - FRESH_MS) },
    }),
    Job.find({ status: { $in: OPEN_JOB } }).select('driver status'),
  ]);
  return drivers
    .filter((driver) => !licenceExpiry(driver).expired)
    .map((driver) => {
      const own = open.filter((job) => job.driver.equals(driver._id));
      return {
        driver,
        openJobs: own.length,
        // One unanswered request at a time.
        waiting: own.some((job) => job.status === 'offered'),
      };
    });
}

async function loadContext() {
  const [settings, zones, drivers] = await Promise.all([getSettings(), Zone.find(), availableDrivers()]);
  return { settings, zones, drivers };
}

/** When the search for a driver begins: shortly before the trip's time. */
function searchStart(order, leg, settings) {
  const day = leg === 'pickup' ? order.pickupDay : order.deliveryDay;
  const slot = settings.slots.find((s) => s.id === order.pickupSlot) ?? settings.slots[0];
  const from = leg === 'pickup' ? slot?.start : DELIVERY_FROM;
  if (!day || !from) return order.placedAt;
  return new Date(atTime(day, from).getTime() - settings.dispatch.leadMinutes * 60_000);
}

/**
 * What automatic assignment would do with an order now. `history` is the order's
 * jobs, newest first. `immediate` is the admin asking for a driver right away.
 */
function plan(order, leg, history, context, { immediate = false } = {}) {
  const { settings, zones, drivers } = context;
  const manual = (message) => ({ state: 'manual', message });

  if (!settings.dispatch.enabled && !immediate) return manual('Automatic assignment is switched off.');
  if (order.outsideZone) return manual('The address is outside your zones. Assign a driver yourself.');
  if (!hasPoint(legPlace(order, leg).location)) {
    return manual('The address has no map pin. Assign a driver yourself.');
  }
  const zone = order.zone?.id ? zones.find((z) => z._id.equals(order.zone.id)) : null;
  const { billing } = rulesFor(settings, zone, order.shop);
  if (!billing.driver[`${leg}PerKm`]) return manual(`Set the ${leg} rate per km first.`);
  if (!hasPoint(billing.shop)) return manual('Set the shop location first.');

  const trips = history.filter((job) => job.type === leg);
  if (!immediate && trips[0]?.status === 'missed') {
    return manual('This trip was reported missed. Assign it again when the customer is ready.');
  }
  const startAt = searchStart(order, leg, settings);
  if (!immediate && startAt > new Date()) {
    return { state: 'scheduled', message: 'The search for a driver starts later.', startAt };
  }

  const refused = new Set(
    trips
      .filter(
        (job) =>
          job.status === 'declined' ||
          (!immediate && job.status === 'expired' && Date.now() - job.closedAt < RETRY_AFTER_MS),
      )
      .map((job) => String(job.driver)),
  );
  // A pickup starts at the customer; a delivery starts by collecting at the shop.
  const target = leg === 'pickup' ? legPlace(order, 'pickup').location : billing.shop;
  const candidates = drivers
    .filter((d) => !refused.has(d.driver.id) && !d.waiting && d.openJobs < MAX_OPEN_JOBS)
    .map((d) => ({ ...d, km: straightLineKm(target, d.driver.location) }))
    // An order in a zone goes only to drivers inside it; the radius is for orders without one.
    .filter((d) =>
      zone ? contains(zone.boundary, d.driver.location) : d.km <= settings.dispatch.radiusKm,
    )
    .sort((a, b) => a.km - b.km || a.openJobs - b.openJobs);

  if (!candidates.length) {
    return {
      state: 'searching',
      message: zone
        ? `No online driver with a live location is in ${zone.name} yet.`
        : 'No online driver with a live location is nearby yet.',
    };
  }
  return { state: 'ready', message: `Asking ${candidates[0].driver.name} next.`, candidates };
}

const historyOf = (codes) => Job.find({ orderId: { $in: codes } }).sort({ createdAt: -1 });

/** The plan for one order, as shown to the admin. Null if it needs no driver. */
async function describe(order) {
  const leg = legFor(order);
  if (!leg) return null;
  const [context, history] = await Promise.all([loadContext(), historyOf([order.code])]);
  const { state, message, startAt } = plan(order, leg, history, context);
  return { state, message, startAt };
}

/** The admin's "send to the nearest driver now". */
async function dispatchNow(order) {
  const leg = legFor(order);
  if (!leg) throw new HttpError(409, noDriverReason(order));
  const [context, history] = await Promise.all([loadContext(), historyOf([order.code])]);
  if (history.some((job) => job.type === leg && OPEN_JOB.includes(job.status))) {
    throw new HttpError(409, 'A driver already has this trip');
  }
  const result = plan(order, leg, history, context, { immediate: true });
  if (result.state !== 'ready') throw new HttpError(409, result.message);
  await assignDriver(order, result.candidates[0].driver, { auto: true });
}

/** Withdraws automatic requests that ran out of time or whose driver left. */
async function expireOffers() {
  const offered = await Job.find({
    status: 'offered',
    $or: [{ auto: true }, { assignmentType: 'personal' }],
  }).populate('driver', 'online');
  const now = new Date();
  for (const job of offered) {
    if (job.offerExpiresAt > now && job.driver?.online) continue;
    // Only if the driver has not answered in the meantime.
    const expired = await Job.findOneAndUpdate(
      { _id: job._id, status: 'offered' },
      { status: 'expired', current: false, closedAt: now },
      { returnDocument: 'after' },
    );
    if (expired) await syncFromJob(expired);
  }
}

// Problems already logged, so a stuck order is not reported every few seconds.
const reported = new Set();

async function offerWaitingOrders() {
  const context = await loadContext();
  if (!context.settings.dispatch.enabled || !context.drivers.length) return;

  const busy = await Job.distinct('orderId', { status: { $in: OPEN_JOB } });
  const waiting = await Order.find({
    cancelled: false,
    stage: { $in: [STAGE.BOOKED, STAGE.READY] },
    outsideZone: { $ne: true },
    code: { $nin: busy },
  }).sort({ placedAt: 1 });
  // Most urgent trip first; orders for the same time keep the order they were placed in.
  const urgency = (order) => searchStart(order, legFor(order), context.settings).getTime();
  const orders = waiting
    // A leg the customer does themselves needs no driver. Seller-first assignment
    // handles the pickup and, once opened, the return of a partner shop's order.
    .filter((order) => {
      const leg = legFor(order);
      if (!leg) return false;
      if (leg === 'pickup' && order.assignment?.state) return false;
      if (leg === 'delivery' && order.returnAssignment?.state) return false;
      return true;
    })
    .sort((a, b) => urgency(a) - urgency(b)).slice(0, BATCH);
  if (!orders.length) return;
  const history = await historyOf(orders.map((order) => order.code));

  for (const order of orders) {
    const leg = legFor(order);
    const result = plan(order, leg, history.filter((job) => job.orderId === order.code), context);
    if (result.state !== 'ready') continue;
    const [nearest] = result.candidates;
    try {
      // Read again: the admin or customer may have just changed it.
      const latest = await Order.findById(order._id);
      if (!latest || legFor(latest) !== leg) continue;
      await assignDriver(latest, nearest.driver, { auto: true });
      nearest.waiting = true;
      nearest.openJobs += 1;
    } catch (err) {
      const problem = `${order.code}: ${err.message}`;
      if (!reported.has(problem)) console.warn('Automatic assignment skipped', problem);
      reported.add(problem);
    }
  }
}

async function tick() {
  await expireOffers();
  await offerWaitingOrders();
}

let running = false;

function startDispatcher() {
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await tick();
    } catch (err) {
      console.error('Automatic assignment failed:', err.message);
    } finally {
      running = false;
    }
  }, TICK_MS).unref();
}

export { startDispatcher, tick, plan, describe, dispatchNow };
