/**
 * Watches for changes worth telling someone about. Reading the database, not
 * hooking each route, covers every way an order moves, and never announces a
 * change that a transaction rolled back.
 */
const { Order, STAGE, STAGES } = require('../models/Order');
const { Job } = require('../models/Job');
const { ZoneBroadcast } = require('../models/ZoneBroadcast');
const { Customer } = require('../models/Customer');
const { Commission } = require('../models/Finance');
const { getSettings } = require('../models/Settings');
const { send } = require('./push');

const TICK_MS = 5000;
const BATCH = 200;

// An order's state as one string, e.g. "2:false".
const STATE = { $concat: [{ $toString: '$stage' }, ':', { $toString: '$cancelled' }] };

/** Marks what already exists as announced, so a first start sends nothing old. */
async function baseline() {
  await Promise.all([
    Order.updateMany({ pushedState: null }, [{ $set: { pushedState: STATE } }], { updatePipeline: true }),
    Job.updateMany({ pushed: null }, { pushed: true }),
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
    const state = `${order.stage}:${order.cancelled}`;
    if (!(await claim(Order, { _id: order._id, pushedState: before }, { pushedState: state }))) continue;

    const tag = `${order.code}:${state}`;
    const status = order.cancelled ? 'Cancelled' : STAGES[order.stage];
    if (auto.orderStatus && (before !== null || order.cancelled || order.stage > STAGE.BOOKED)) {
      await send('customer', order.customer, {
        title: `Order #${order.code}`,
        body: status,
        tag,
        link: `/laundry/orders/${order.code}`,
      });
    }
    if (!order.shop?.id) continue;
    if (before === null && !order.cancelled) {
      await send('shop', order.shop.id, { title: 'New laundry order', body: `#${order.code}`, tag });
    } else if (order.cancelled) {
      await send('shop', order.shop.id, { title: 'Order cancelled', body: `#${order.code}`, tag });
    }
  }
}

async function jobs(auto) {
  const fresh = await Job.find({ pushed: null }).limit(BATCH);
  for (const job of fresh) {
    if (!(await claim(Job, { _id: job._id, pushed: null }, { pushed: true }))) continue;
    // The driver's own request, so it is sent whatever the admin's switches say about customers.
    if (job.status === 'offered' && auto.driverAssignment) {
      await send('driver', job.driver, {
        title: `New ${job.type} request`,
        body: `#${job.orderId} · ${job.customer.area}`,
        tag: job.id,
      });
    }
  }
}

/** A new zone broadcast goes to every driver it was sent to. */
async function broadcasts(auto) {
  const fresh = await ZoneBroadcast.find({ pushed: null, status: 'active' }).limit(BATCH);
  for (const broadcast of fresh) {
    if (!(await claim(ZoneBroadcast, { _id: broadcast._id, pushed: null }, { pushed: true }))) continue;
    if (!auto.driverAssignment) continue;
    await send('driver', broadcast.targets, {
      title: 'New pickup request',
      body: `#${broadcast.orderCode} · ${broadcast.zoneName || 'Nearby'}`,
      tag: `broadcast:${broadcast.id}`,
      link: '/driver/requests',
    });
  }
}

async function referrals(auto) {
  const joined = await Customer.find({ pushed: null, sponsor: { $ne: null } }).limit(BATCH);
  for (const customer of joined) {
    if (!(await claim(Customer, { _id: customer._id, pushed: null }, { pushed: true }))) continue;
    if (!auto.referralJoined) continue;
    await send('customer', customer.sponsor, {
      title: 'Referral joined',
      body: `${customer.name} joined with your code`,
      link: '/laundry/refer',
    });
  }
}

async function commissions(auto) {
  const credited = await Commission.find({ pushed: null, status: 'approved' }).limit(BATCH);
  for (const commission of credited) {
    if (!(await claim(Commission, { _id: commission._id, pushed: null }, { pushed: true }))) continue;
    if (!auto.commissionCredited) continue;
    await send('customer', commission.earner, {
      title: 'Commission credited',
      body: `₹${commission.amount} was added to your wallet`,
      link: '/laundry/wallet',
    });
  }
}

async function tick() {
  const { autoNotifications: auto } = await getSettings();
  await orders(auto);
  await jobs(auto);
  await broadcasts(auto);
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

module.exports = { startNotifier, baseline, tick, announceBroadcasts };
