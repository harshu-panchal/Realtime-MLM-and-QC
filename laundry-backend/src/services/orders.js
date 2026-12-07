/**
 * Keeps orders and driver jobs in step. An admin changes an order and the driver
 * sees a job; a driver acts on a job and the order moves on.
 */
const mongoose = require('mongoose');
const { Order, STAGE } = require('../models/Order');
const { Job } = require('../models/Job');
const { Refund } = require('../models/Finance');
const { getSettings } = require('../models/Settings');
const { moveMoney } = require('./wallet');
const { createCommissions } = require('./commissions');
const { issueInvoice } = require('./invoices');
const { driverPay } = require('./billing');
const { handleOrderCancellationOffer } = require('./offerService');
const { tripDistance, hasPoint } = require('./distance');
const { rulesFor } = require('./zones');
const trips = require('./trips');
const { Zone } = require('../models/Zone');
const { dayKey, atTime, addDays } = require('../utils/time');
const { HttpError } = require('../utils/http');

const OPEN_JOB = ['offered', 'assigned'];
const DELIVERY_BY = '18:30';

/** Everything that happens once an order has been delivered. */
async function afterDelivery(order) {
  await issueInvoice(order);
  await createCommissions(order);
}

/** Which trip the order needs a driver for, or null if none right now. */
function legFor(order) {
  if (order.cancelled) return null;
  if (order.stage <= STAGE.PICKUP_ASSIGNED) return 'pickup';
  // No driver is wanted for an order the shop is delivering.
  if (order.shopDelivers) return null;
  if (order.stage === STAGE.READY || order.stage === STAGE.OUT_FOR_DELIVERY) return 'delivery';
  return null;
}

/** Closes the order's open trips one at a time, so each is recorded in the audit trail. */
async function cancelJobs(code, extra = {}, by = {}) {
  const open = await Job.find({ orderId: code, status: { $in: OPEN_JOB }, ...extra });
  for (const job of open) {
    const closed = await Job.findOneAndUpdate(
      { _id: job._id, status: { $in: OPEN_JOB } },
      { status: 'cancelled', current: false, closedAt: new Date() },
      { returnDocument: 'after' },
    );
    if (closed) await trips.syncStatus(closed, by);
  }
}

function assertOpen(order) {
  if (order.cancelled) throw new HttpError(409, 'This order is cancelled');
  if (order.stage === STAGE.DELIVERED) throw new HttpError(409, 'This order is already delivered');
}

/**
 * The customer's chosen day while it is still ahead. Otherwise today if the time
 * has not passed, or tomorrow.
 */
function nextDue(time, chosen) {
  const today = dayKey();
  const ahead = (day) => atTime(day, time) > new Date();
  const day = chosen && ahead(chosen) ? chosen : ahead(today) ? today : addDays(today, 1);
  return { day, dueAt: atTime(day, time) };
}

/**
 * Offers the order's next trip to a driver. `distanceKm` is the admin's own
 * figure; without it the distance is measured. An `auto` offer never replaces
 * another driver's and runs out if it is not answered. A `personal` trip is a
 * seller's own driver, who is paid by the seller: no rate or distance is needed.
 */
async function assignDriver(
  order,
  driver,
  { distanceKm, auto = false, personal = false, assignmentType, shopId, offerSeconds, by = {} } = {},
) {
  assertOpen(order);
  const leg = legFor(order);
  if (!leg) throw new HttpError(409, 'Mark the order ready for delivery first');

  const [settings, zone] = await Promise.all([
    getSettings(),
    order.zone?.id ? Zone.findById(order.zone.id) : null,
  ]);
  const { billing } = rulesFor(settings, zone, order.shop);
  const { slots, dispatch } = settings;
  const slot = slots.find((s) => s.id === order.pickupSlot) ?? slots[0];
  const isPickup = leg === 'pickup';

  if (!personal && !billing.driver[`${leg}PerKm`]) {
    throw new HttpError(409, `Set the ${leg} rate per km in Fees, GST & commission first`);
  }
  // Measured first, so a slow map service never leaves the order half changed.
  const distance = personal
    ? { km: distanceKm }
    : distanceKm === undefined
      ? await tripDistance(billing.shop, order)
      : { km: distanceKm, source: 'admin' };
  // Without a distance the trip would pay nothing.
  if (!personal && !distance?.km) {
    throw new HttpError(
      409,
      hasPoint(billing.shop)
        ? 'The distance could not be measured. Enter the trip km and assign again.'
        : 'Set the shop location in Fees, GST & commission, or enter the trip km',
    );
  }
  const { net, ...pay } = personal ? { net: 0 } : driverPay(billing, leg, distance.km);

  if (!auto) await cancelJobs(order.code, {}, by);
  // With `auto`, a trip another driver holds stays current and blocks this one.
  await Job.updateMany(
    { orderId: order.code, type: leg, status: { $nin: OPEN_JOB } },
    { current: false },
  );
  let job;
  try {
    job = await Job.create({
      orderId: order.code,
      type: leg,
      driver: driver._id,
      status: 'offered',
      tripStatus: 'offered',
      tripTimes: [{ status: 'offered', at: new Date() }],
      auto,
      assignmentType: assignmentType ?? (auto ? 'auto' : 'admin'),
      shopRef: shopId,
      offerExpiresAt: auto
        ? new Date(Date.now() + dispatch.offerSeconds * 1000)
        : offerSeconds
          ? new Date(Date.now() + offerSeconds * 1000)
          : undefined,
      zoneName: order.zone?.name,
      shop: order.shop?.name
        ? { name: order.shop.name, address: order.shop.address, lat: order.shop.lat, lng: order.shop.lng }
        : undefined,
      ...nextDue(isPickup ? slot.end : DELIVERY_BY, isPickup ? order.pickupDay : order.deliveryDay),
      slotLabel: isPickup ? slot.label : '',
      customer: {
        name: order.customerName,
        phone: order.phone,
        address: order.address,
        area: order.area,
        note: order.instructions,
        location: order.location,
      },
      distanceKm: distance.km,
      distanceSource: distance.source,
      service: order.service,
      pieces: order.pieces,
      otp: isPickup ? order.pickupOtp : order.deliveryOtp,
      payment: isPickup
        ? undefined
        : {
            method: order.payment.method,
            amount: order.payment.method === 'cod' ? (order.finalPayable ?? order.total) : 0,
          },
      earning: net,
      pay: personal ? undefined : pay,
    });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'Another change was just made. Try again.');
    throw err;
  }
  await trips.recordOffered(job, by);

  order.driver = driver._id;
  order.driverName = driver.name;
  if (isPickup) order.stage = STAGE.PICKUP_ASSIGNED;
  await order.save();
}

async function setStage(order, stage) {
  assertOpen(order);
  if (stage === order.stage) return;

  // These two stages mean a driver is on the job, so one must exist.
  if (stage === STAGE.PICKUP_ASSIGNED || stage === STAGE.OUT_FOR_DELIVERY) {
    const type = stage === STAGE.PICKUP_ASSIGNED ? 'pickup' : 'delivery';
    const open = await Job.exists({ orderId: order.code, type, status: { $in: OPEN_JOB } });
    if (!open) throw new HttpError(409, 'Assign a driver first');
  }

  // Close the trips that no longer apply at the new stage.
  if (stage === STAGE.BOOKED || stage === STAGE.DELIVERED) {
    await cancelJobs(order.code);
  } else {
    if (stage >= STAGE.PICKED_UP) await cancelJobs(order.code, { type: 'pickup' });
    if (stage < STAGE.READY) await cancelJobs(order.code, { type: 'delivery' });
  }

  order.stage = stage;
  // Moving an order back undoes the shop's choice to deliver it.
  if (stage < STAGE.READY) order.shopDelivers = false;
  if (stage === STAGE.BOOKED) {
    order.driver = null;
    order.driverName = '';
  }
  if (stage === STAGE.DELIVERED) {
    order.deliveredAt = new Date();
    if (order.payment.method !== 'cod') order.payment.paid = true;
  }
  await order.save();
  // Washing has started, so the clothes have certainly reached the shop.
  if (stage >= STAGE.PROCESSING) await trips.completePickup(order.code);
  if (stage === STAGE.DELIVERED) await afterDelivery(order);
}

/** How much money has actually been collected on an order (handles partial wallet + COD). */
function collectedAmount(order) {
  if (order.payment?.paid) return order.total;
  return order.payment?.walletPaid ?? order.walletDeduction ?? 0;
}

/** Returns money to the customer's wallet and records the refund. Never restores redeemed coupons. */
async function refundOrder(order, amount, reason, { session } = {}) {
  const maxPaid = collectedAmount(order);
  if (maxPaid <= 0) {
    throw new HttpError(409, 'No payment was received for this order');
  }
  // Reserving the amount first stops two refunds from exceeding what was paid.
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, refunded: { $lte: maxPaid - amount } },
    { $inc: { refunded: amount }, refundRequest: null },
    { returnDocument: 'after', session },
  );
  if (!updated) throw new HttpError(409, 'The refund is more than what is left on this order');

  const refund = new Refund({
    orderCode: order.code,
    customer: order.customer,
    amount,
    reason,
    at: new Date(),
  });
  await refund.save({ session });
  await moveMoney(
    order.customer,
    { type: 'refund', title: 'Order refund', detail: `#${order.code}`, amount },
    { session },
  );
  return updated;
}

async function cancelOrder(order) {
  assertOpen(order);
  const settings = await getSettings();
  const session = await mongoose.startSession();
  let cancelled;

  try {
    await session.withTransaction(async () => {
      cancelled = await Order.findOneAndUpdate(
        { _id: order._id, cancelled: false, stage: { $lt: STAGE.DELIVERED } },
        { cancelled: true },
        { returnDocument: 'after', session },
      );
      if (!cancelled) throw new HttpError(409, 'This order can no longer be cancelled');

      await handleOrderCancellationOffer({ order: cancelled, settings, session });

      const due = Math.max(collectedAmount(cancelled) - cancelled.refunded, 0);
      if (due > 0) await refundOrder(cancelled, due, 'Order cancelled', { session });
    });
  } finally {
    await session.endSession();
  }

  await cancelJobs(order.code);
  await require('./assignment').cancelFor(order.code);
}

/**
 * Applies what was just done with a job to its trip and its order. `by` names
 * who did it when that was not the driver.
 */
async function syncFromJob(job, by) {
  await trips.syncStatus(job, by);
  await require('./assignment').onJobChange(job);
  const order = await Order.findOne({ code: job.orderId });
  if (!order || order.cancelled || order.stage === STAGE.DELIVERED) return;
  const isPickup = job.type === 'pickup';

  if (job.status === 'assigned') {
    if (!isPickup && order.stage === STAGE.READY) order.stage = STAGE.OUT_FOR_DELIVERY;
  } else if (['declined', 'expired', 'missed', 'cancelled'].includes(job.status)) {
    if (String(order.driver) !== String(job.driver)) return;
    order.driver = null;
    order.driverName = '';
    if (isPickup && order.stage === STAGE.PICKUP_ASSIGNED) order.stage = STAGE.BOOKED;
    if (!isPickup && order.stage === STAGE.OUT_FOR_DELIVERY) order.stage = STAGE.READY;
  } else if (job.status === 'done') {
    order.liveLocation = undefined; // the trip is over
    if (isPickup) {
      order.pieces = job.pieces;
      if (order.stage <= STAGE.PICKUP_ASSIGNED) order.stage = STAGE.PICKED_UP;
    } else {
      order.stage = STAGE.DELIVERED;
      order.deliveredAt = job.closedAt;
      order.payment.paid =
        order.payment.method !== 'cod' || job.payment.cashStatus === 'collected';
    }
  }

  await order.save();
  if (order.stage === STAGE.DELIVERED) await afterDelivery(order);
}

module.exports = { OPEN_JOB, legFor, nextDue, assignDriver, setStage, cancelOrder, refundOrder, syncFromJob, cancelJobs };
