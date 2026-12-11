/**
 * Watches for changes worth telling someone about. Reading the database, not
 * hooking each route, covers every way an order moves, and never announces a
 * change that a transaction rolled back. Each message is one of the typed
 * notifications in ./notifications, with its deep link.
 *
 * Assignment decisions and trip status changes are read from the JobEvent audit
 * trail: one row, one claim, at most one notification per audience.
 */
import { Order, STAGE, STAGES } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { JobEvent } from '../models/JobEvent.js';
import { Driver } from '../models/Driver.js';
import { ZoneBroadcast } from '../models/ZoneBroadcast.js';
import { Customer } from '../models/Customer.js';
import { Commission } from '../models/Finance.js';
import { getSettings } from '../models/Settings.js';
import { notify } from './notifications.js';
import * as logistics from './logistics.js';
import * as __logisticsSweep from './logisticsSweep.js';

// Reminders and no-shows are looked for once a minute, not every tick.
const SWEEP_MS = 60_000;
let lastSweep = 0;

const TICK_MS = 5000;
const BATCH = 200;

// An order's state as one string, e.g. "2:false:1:0" (stage:cancelled:accepted:confirmed).
const STATE = {
  $concat: [
    { $toString: '$stage' },
    ':',
    { $toString: '$cancelled' },
    ':',
    { $cond: [{ $ifNull: ['$sellerAcceptedAt', false] }, '1', '0'] },
    ':',
    { $cond: [{ $ifNull: ['$returnDetails.customerConfirmedAt', false] }, '1', '0'] },
  ],
};

/** Marks what already exists as announced, so a first start sends nothing old. */
async function baseline() {
  await Promise.all([
    Order.updateMany({ pushedState: null }, [{ $set: { pushedState: STATE } }], { updatePipeline: true }),
    Job.updateMany({ pushed: null }, { pushed: true }),
    JobEvent.updateMany({ pushed: null }, { pushed: true }),
    Commission.updateMany({ pushed: null, status: 'approved' }, { pushed: true }),
    Customer.updateMany({ pushed: null, sponsor: { $ne: null } }, { pushed: true }),
  ]);
}

/** Records that something is being announced. False if another process got there first. */
async function claim(Model, filter, update) {
  const { modifiedCount } = await Model.updateOne(filter, update);
  return modifiedCount === 1;
}

async function orders(auto) {
  const changed = await Order.find({ $expr: { $ne: ['$pushedState', STATE] } }).limit(BATCH);
  for (const order of changed) {
    const before = order.pushedState ?? null;
    const accepted = order.sellerAcceptedAt ? '1' : '0';
    const confirmed = order.returnDetails?.customerConfirmedAt ? '1' : '0';
    const state = `${order.stage}:${order.cancelled}:${accepted}:${confirmed}`;
    if (!(await claim(Order, { _id: order._id, pushedState: before }, { pushedState: state }))) continue;

    const tag = `${order.code}:${state}`;
    const justAccepted =
      !order.cancelled &&
      order.stage === STAGE.BOOKED &&
      Boolean(order.sellerAcceptedAt) &&
      typeof before === 'string' &&
      before.startsWith(`${STAGE.BOOKED}:false:0`);

    if (justAccepted) {
      await notify('order.accepted', order.customer, { code: order.code, shopName: order.shop?.name, tag }, auto);
    } else if (before !== null || order.cancelled || order.stage > STAGE.BOOKED) {
      // The detailed status: "Ready for collection" rather than "Ready for delivery" for a self collection.
      const status = order.cancelled ? 'Cancelled' : (logistics.statusOf(order).label ?? STAGES[order.stage]);
      await notify('order.status', order.customer, { code: order.code, status, tag }, auto);
    }
    if (!order.shop?.id) continue;
    if (before === null && !order.cancelled) {
      await notify('order.new', order.shop.id, { code: order.code, tag }, auto);
    } else if (order.cancelled) {
      await notify('order.cancelled', order.shop.id, { code: order.code, tag }, auto);
    }
  }
}

async function jobs(auto) {
  const fresh = await Job.find({ pushed: null }).limit(BATCH);
  for (const job of fresh) {
    if (!(await claim(Job, { _id: job._id, pushed: null }, { pushed: true }))) continue;
    // The driver's own request, so it is sent whatever the admin's switches say about customers.
    if (job.status === 'offered') {
      await notify(
        'trip.offered',
        job.driver,
        { code: job.orderId, jobId: job.id, leg: job.type, area: job.customer.area, tag: job.id },
        auto,
      );
    }
  }
}

/** A new zone broadcast goes to every driver it was sent to. */
async function broadcasts(auto) {
  const fresh = await ZoneBroadcast.find({ pushed: null, status: 'active' }).limit(BATCH);
  for (const broadcast of fresh) {
    if (!(await claim(ZoneBroadcast, { _id: broadcast._id, pushed: null }, { pushed: true }))) continue;
    await notify(
      'trip.request',
      broadcast.targets,
      {
        code: broadcast.orderCode,
        broadcastId: broadcast.id,
        zoneName: broadcast.zoneName,
        leg: broadcast.tripType ?? 'pickup',
        tag: `broadcast:${broadcast.id}`,
      },
      auto,
    );
  }
}

// Which trip statuses mean the driver is coming to, or is at, which place.
const AT_CUSTOMER = {
  pickup: { heading_to_pickup: 'trip.driver_on_the_way', arrived_at_pickup: 'trip.driver_arrived' },
  delivery: { heading_to_drop: 'trip.driver_on_the_way', arrived_at_drop: 'trip.driver_arrived' },
};
const AT_SHOP = {
  pickup: { heading_to_drop: 'trip.driver_heading_to_shop', arrived_at_drop: 'trip.driver_at_shop' },
  delivery: { heading_to_pickup: 'trip.driver_heading_to_shop', arrived_at_pickup: 'trip.driver_at_shop' },
};

// Assignment decisions the seller hears about.
const FOR_SELLER = {
  window_expired: 'assignment.window_ended',
  driver_accepted: 'assignment.driver_accepted',
  reopened: 'assignment.driver_released',
  broadcast_expired: 'assignment.broadcast_failed',
};

/**
 * Pickup and return events: reminders, no-shows, receipts and changes. Each is
 * [audience, type] pairs, given who acted.
 */
const LOGISTICS_EVENTS = {
  received_at_shop: () => [['customer', 'logistics.received_at_shop']],
  dropoff_reminder: () => [['customer', 'logistics.dropoff_reminder']],
  dropoff_missed: () => [['customer', 'logistics.dropoff_missed'], ['shop', 'logistics.dropoff_missed_shop']],
  collection_reminder: () => [['customer', 'logistics.collection_reminder']],
  uncollected: () => [['customer', 'logistics.uncollected'], ['shop', 'logistics.uncollected_shop']],
  change_requested: (actor) =>
    actor === 'customer' ? [['shop', 'logistics.change_requested']] : [['customer', 'logistics.change_proposed']],
  change_rejected: (actor) =>
    actor === 'seller' ? [['customer', 'logistics.change_answered']] : [['shop', 'logistics.proposal_answered']],
  change_approved: (actor) =>
    actor === 'seller' ? [['customer', 'logistics.change_answered']] : [['shop', 'logistics.proposal_answered']],
  logistics_changed: (actor) => (actor === 'customer' ? [['shop', 'logistics.changed']] : []),
};

/** Tells whoever needs to know about one audit trail row. */
async function announceEvent(event, auto) {
  const order = await Order.findOne({ code: event.orderCode }).select('code customer shop cancelled');
  if (!order) return;
  const driver = event.driver ? await Driver.findById(event.driver).select('name') : null;
  const params = {
    code: order.code,
    jobId: event.job ? String(event.job) : undefined,
    leg: event.leg,
    driverName: driver?.name,
    tag: `${order.code}:${event.leg ?? 'assignment'}:${event.to ?? event.action}`,
  };
  const shopId = order.shop?.id;

  const logisticsEvent = LOGISTICS_EVENTS[event.action];
  if (logisticsEvent) {
    if (order.cancelled) return;
    const extra = {
      to: logistics.LABELS[event.to] ?? event.to,
      approved: event.action === 'change_approved',
      slotLabel: event.note,
      tag: `${order.code}:${event.action}:${event._id}`,
    };
    for (const [audience, type] of logisticsEvent(event.actorType)) {
      const owner = audience === 'customer' ? order.customer : shopId;
      if (owner) await notify(type, owner, { ...params, ...extra }, auto);
    }
    return;
  }

  if (event.action !== 'trip_status') {
    const type = FOR_SELLER[event.action];
    if (type && shopId && !order.cancelled) await notify(type, shopId, params, auto);
    // The customer hears who is coming, for either trip.
    if (event.action === 'driver_accepted' && !order.cancelled) {
      await notify('trip.driver_assigned', order.customer, params, auto);
    }
    return;
  }

  // Someone else ended the driver's trip: the driver must stop.
  if (event.to === 'cancelled' && event.actorType !== 'driver' && event.driver) {
    await notify('trip.cancelled', event.driver, params, auto);
    return;
  }
  if (order.cancelled) return;
  const toCustomer = AT_CUSTOMER[event.leg]?.[event.to];
  if (toCustomer) await notify(toCustomer, order.customer, params, auto);
  const toShop = AT_SHOP[event.leg]?.[event.to];
  if (toShop && shopId) await notify(toShop, shopId, params, auto);
}

async function events(auto) {
  const fresh = await JobEvent.find({ pushed: null }).sort({ at: 1, _id: 1 }).limit(BATCH);
  for (const event of fresh) {
    if (!(await claim(JobEvent, { _id: event._id, pushed: null }, { pushed: true }))) continue;
    await announceEvent(event, auto);
  }
}

async function referrals(auto) {
  const joined = await Customer.find({ pushed: null, sponsor: { $ne: null } }).limit(BATCH);
  for (const customer of joined) {
    if (!(await claim(Customer, { _id: customer._id, pushed: null }, { pushed: true }))) continue;
    await notify('referral.joined', customer.sponsor, { name: customer.name }, auto);
  }
}

async function commissions(auto) {
  const credited = await Commission.find({ pushed: null, status: 'approved' }).limit(BATCH);
  for (const commission of credited) {
    if (!(await claim(Commission, { _id: commission._id, pushed: null }, { pushed: true }))) continue;
    await notify('commission.credited', commission.earner, { amount: commission.amount }, auto);
  }
}

async function tick() {
  const { autoNotifications: auto } = await getSettings();
  if (Date.now() - lastSweep >= SWEEP_MS) {
    lastSweep = Date.now();
    await __logisticsSweep.sweep().catch((err) => console.error('Logistics sweep failed:', err.message));
  }
  await orders(auto);
  await jobs(auto);
  await broadcasts(auto);
  await events(auto);
  await referrals(auto);
  await commissions(auto);
}

async function startNotifier() {
  await baseline();
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await tick();
    } catch (err) {
      console.error('Notifications failed:', err.message);
    } finally {
      running = false;
    }
  }, TICK_MS).unref();
}

/** Sends any waiting broadcast now, without waiting for the next tick. */
async function announceBroadcasts() {
  const { autoNotifications } = await getSettings();
  await broadcasts(autoNotifications);
}

export { startNotifier, baseline, tick, announceBroadcasts };
