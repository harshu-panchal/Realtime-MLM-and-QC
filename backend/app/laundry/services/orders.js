/**
 * Keeps orders and driver jobs in step. An admin changes an order and the driver
 * sees a job; a driver acts on a job and the order moves on.
 */
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Order, STAGE } from '../models/Order.js';
import { Shop } from '../models/Shop.js';
import * as logistics from './logistics.js';
import { Job } from '../models/Job.js';
import { Refund } from '../models/Finance.js';
import { getSettings } from '../models/Settings.js';
import { moveMoney } from './wallet.js';
import { createCommissions } from './commissions.js';
import { issueInvoice } from './invoices.js';
import { driverPay, sellerDriverPay } from './billing.js';
import { SellerDriverPayout } from '../models/SellerDriverPayout.js';
import { handleOrderCancellationOffer } from './offerService.js';
import { tripDistance, hasPoint } from './distance.js';
import { activeZones, rulesFor } from './zones.js';
import * as trips from './trips.js';
import { Zone } from '../models/Zone.js';
import { dayKey, atTime, addDays } from '../utils/time.js';
import { HttpError } from '../utils/http.js';
import * as __shopEarnings from './shopEarnings.js';
import * as __assignment from './assignment.js';
import * as __driverEarnings from './driverEarnings.js';

const OPEN_JOB = ['offered', 'assigned'];
const DELIVERY_BY = '18:30';

/** Everything that happens once an order has been delivered. */
async function afterDelivery(order) {
  await issueInvoice(order);
  await createCommissions(order);
  if (order.shop?.id) {
    const shop = await Shop.findById(order.shop.id).select('commissionHold commissionWarn');
    if (shop) {
      const shopEarnings = __shopEarnings;
      await shopEarnings.recomputeCommissionHold(shop).catch((err) => console.warn('Commission hold recompute failed:', err.message));
      // Fresh online revenue may be enough to clear a hold this order's
      // COD siblings put the shop under; nothing to do for a COD order
      // itself, since it only ever adds to what is owed, not what covers it.
      if (order.payment?.method !== 'cod') {
        await shopEarnings.autoSettleIfCovered(shop).catch((err) => console.warn('Auto-settlement failed:', err.message));
      }
    }
  }
}

/**
 * Which trip the order needs a driver for, or null if none right now. A leg the
 * customer does themselves never needs one.
 */
function legFor(order) {
  if (order.cancelled) return null;
  const { pickup, ret } = logistics.methodsOf(order);
  if (order.stage <= STAGE.PICKUP_ASSIGNED) return pickup === logistics.PICKUP.SELF ? null : 'pickup';
  // No driver is wanted for an order the shop is delivering.
  if (order.shopDelivers) return null;
  if (order.stage === STAGE.READY || order.stage === STAGE.OUT_FOR_DELIVERY) {
    if (order.returnDetails?.choicePending) return null;
    return ret === logistics.RETURN.SELF ? null : 'delivery';
  }
  return null;
}

/** Why no driver can be assigned now, in words for the admin or seller. */
function noDriverReason(order) {
  const { pickup, ret } = logistics.methodsOf(order);
  if (order.stage <= STAGE.PICKUP_ASSIGNED && pickup === logistics.PICKUP.SELF) {
    return 'The customer is dropping the clothes off at the shop. No pickup driver is needed.';
  }
  if (order.stage === STAGE.READY && order.returnDetails?.choicePending) {
    return 'Waiting for the customer to choose driver delivery or self-collection.';
  }
  if (order.stage >= STAGE.READY && ret === logistics.RETURN.SELF) {
    return 'The customer is collecting the clothes from the shop. No delivery driver is needed.';
  }
  return 'Mark the order ready for delivery first';
}

const newOtp = () => String(crypto.randomInt(0, 10000)).padStart(4, '0');

/**
 * The order has just become ready. A self collection gets a fresh collection
 * code, shown to the customer only now; a seller delivery opens the seller's
 * own-driver-first assignment of the return trip.
 */
async function prepareReturn(order) {
  if (!order.pickupMethod) return; // older orders keep the old flow
  const now = new Date();
  order.set('returnDetails.readyAt', now);
  order.set('returnDetails.reminderAt', undefined);
  order.set('returnDetails.missedAt', undefined);

  if (order.shop?.id && !order.shopDelivers && !order.returnAssignment?.state && !order.returnDetails?.choiceConfirmedAt) {
    const [settings, shop, zones] = await Promise.all([
      getSettings(),
      Shop.findById(order.shop.id),
      activeZones(),
    ]);
    const options = logistics.optionsFor(settings, shop, zones);
    if (options.SELF_COLLECTION.enabled && options.SELLER_DELIVERY.enabled) {
      order.set('returnDetails.choicePending', true);
      order.set('returnDetails.choiceRequestedAt', now);
      return;
    }
    // Only one return option is available now, so proceed with that one cleanly.
    const onlyMethod = options.SELF_COLLECTION.enabled ? logistics.RETURN.SELF : logistics.RETURN.SELLER;
    order.returnMethod = onlyMethod;
    order.set('returnDetails.method', onlyMethod);
  }

  order.set('returnDetails.choicePending', false);
  if (logistics.isSelfCollection(order)) {
    order.deliveryOtp = newOtp();
  } else if (order.shop?.id && !order.shopDelivers && !order.returnAssignment?.state) {
    order.returnAssignment = { state: 'AWAITING_ESTIMATE', broadcastCount: 0 };
  }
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
  { distanceKm, auto = false, personal = false, assignmentType, shopId, offerSeconds, route, by = {} } = {},
) {
  assertOpen(order);
  const leg = legFor(order);
  if (!leg) throw new HttpError(409, noDriverReason(order));

  const [settings, zone, shopDoc] = await Promise.all([
    getSettings(),
    order.zone?.id ? Zone.findById(order.zone.id) : null,
    order.shop?.id ? Shop.findById(order.shop.id).select('phone driverPricing') : null,
  ]);
  const { billing } = rulesFor(settings, zone, order.shop);
  const { slots, dispatch } = settings;
  const slot = slots.find((s) => s.id === order.pickupSlot) ?? slots[0];
  const returnSlot = order.returnSlot ? slots.find((s) => s.id === order.returnSlot) : null;
  const isPickup = leg === 'pickup';
  // A return delivery may go to a different address than the pickup.
  const place = logistics.legPlace(order, leg);
  const cash = isPickup ? 0 : logistics.cashDue(order);

  const payoutRate = billing.driverPayout?.[leg];
  const payoutConfigured = Boolean(payoutRate && (payoutRate.baseFee || payoutRate.includedKm || payoutRate.perKmAfter));
  if (!personal && !payoutConfigured && !billing.driver[`${leg}PerKm`]) {
    throw new HttpError(409, `Set the ${leg} rate in Fees, GST & commission first`);
  }
  // Measured first, so a slow map service never leaves the order half changed.
  // A personal (seller's own) driver needs no distance to be assigned; it is
  // still measured when possible, only to work out what the seller owes them.
  const distance =
    distanceKm === undefined
      ? await tripDistance(billing.shop, place).catch((err) => (personal ? null : Promise.reject(err)))
      : { km: distanceKm, source: 'admin' };
  // Without a distance the trip would pay nothing. A trip that measured to exactly
  // 0 km (pickup at the shop's own address) is still a real measurement, not a
  // failure, so this checks for a number rather than for a truthy one.
  const measured = Number.isFinite(distance?.km);
  if (!personal && !measured) {
    throw new HttpError(
      409,
      hasPoint(billing.shop)
        ? 'The distance could not be measured. Enter the trip km and assign again.'
        : 'Set the shop location in Fees, GST & commission, or enter the trip km',
    );
  }
  const { net, ...pay } = personal
    ? measured
      ? sellerDriverPay(shopDoc?.driverPricing, leg, distance.km)
      : { net: 0 }
    : driverPay(billing, leg, distance.km);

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
      route: route ?? undefined,
      shop: order.shop?.name
        ? {
            name: order.shop.name,
            address: order.shop.address,
            lat: order.shop.lat,
            lng: order.shop.lng,
            phone: shopDoc?.phone,
          }
        : undefined,
      ...nextDue(
        isPickup ? slot.end : (returnSlot?.end ?? DELIVERY_BY),
        isPickup ? order.pickupDay : order.deliveryDay,
      ),
      slotLabel: isPickup ? slot.label : (returnSlot?.label ?? ''),
      customer: {
        name: order.customerName,
        phone: order.phone,
        address: place.address,
        area: place.area,
        note: order.instructions,
        location: place.location,
      },
      distanceKm: distance?.km,
      distanceSource: distance?.source,
      service: order.service,
      pieces: order.pieces,
      otp: isPickup ? order.pickupOtp : order.deliveryOtp,
      // Cash to collect is cash on delivery plus any balance a change to the booking left.
      payment: isPickup
        ? undefined
        : { method: cash > 0 ? 'cod' : order.payment.method, amount: cash },
      earning: net,
      // A personal trip with no measurable distance has nothing to show.
      pay: Object.keys(pay).length ? pay : undefined,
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

  const wasReady = order.stage >= STAGE.READY;
  order.stage = stage;
  // Moving an order back undoes the shop's choice to deliver it.
  if (stage < STAGE.READY) {
    order.shopDelivers = false;
    order.set('returnDetails.choicePending', false);
    order.set('returnDetails.choiceRequestedAt', undefined);
    order.set('returnDetails.choiceConfirmedAt', undefined);
  }
  if (stage === STAGE.READY && !wasReady) await prepareReturn(order);
  // Moved back before ready: the return trip is not wanted yet.
  const closeReturn = stage < STAGE.READY && order.returnAssignment?.state;
  if (closeReturn) order.returnAssignment = undefined;
  if (stage === STAGE.BOOKED) {
    order.driver = null;
    order.driverName = '';
  }
  if (stage === STAGE.DELIVERED) {
    order.deliveredAt = new Date();
    if (order.payment.method !== 'cod') order.payment.paid = true;
  }
  await order.save();
  if (closeReturn) await __assignment.cancelFor(order.code, 'delivery');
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
  await __assignment.cancelFor(order.code);
}

/**
 * Logs what the seller owes their own driver for a just-completed leg, using
 * the rate already fixed on the job at assignment (job.pay, from
 * billing.sellerDriverPay). Ignored if the job was somehow logged twice
 * (the unique index on `job`), so a retried status update stays safe.
 */
async function recordSellerDriverPayout(job) {
  if (!job.shopRef) return;
  try {
    await SellerDriverPayout.create({
      shop: job.shopRef,
      driver: job.driver,
      orderId: job.orderId,
      job: job._id,
      leg: job.type,
      amount: job.pay.gross,
      source: job.payment?.method === 'cod' ? 'cod' : 'online',
    });
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }
}

/**
 * Applies what was just done with a job to its trip and its order. `by` names
 * who did it when that was not the driver.
 */
async function syncFromJob(job, by) {
  await trips.syncStatus(job, by);
  await __assignment.onJobChange(job);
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
      // A personal (seller-owned) driver collects COD cash on behalf of their
      // seller, so it settles through `order.shopCash` (like shop hand-over)
      // rather than Admin's driver cash deposits. A broadcast/platform driver
      // instead keeps their own trip pay out of the cash and owes the admin
      // only what is left (services/driverEarnings.settleCashCollection).
      const cashCollected =
        job.payment?.method === 'cod' && (job.payment.collected ?? 0) > 0 ? job.payment.collected : 0;
      if (job.assignmentType === 'personal' && cashCollected > 0 && !order.shopCash) {
        order.shopCash = cashCollected;
      } else if (cashCollected > 0 && job.assignmentType !== 'personal') {
        await __driverEarnings.settleCashCollection(job, cashCollected);
      }
      order.payment.paid =
        order.payment.method !== 'cod' || job.payment.cashStatus === 'collected';
    }
  }

  await order.save();
  // Logged after the stage is safely committed: a payout-logging failure
  // must never be able to block the order from reaching DELIVERED.
  if (job.status === 'done' && job.assignmentType === 'personal' && job.pay?.gross > 0) {
    await recordSellerDriverPayout(job).catch((err) => console.warn('Seller driver payout logging failed:', err.message));
  }
  if (order.stage === STAGE.DELIVERED) await afterDelivery(order);
}

export { OPEN_JOB, legFor, noDriverReason, newOtp, prepareReturn, nextDue, assignDriver, setStage, cancelOrder, refundOrder, collectedAmount, syncFromJob, cancelJobs };
