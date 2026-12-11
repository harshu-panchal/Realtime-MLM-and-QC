import path from 'node:path';
import express from 'express';
import { Order, STAGES, STAGE, shopStatus } from '../../models/Order.js';
import { Job } from '../../models/Job.js';
import { Driver } from '../../models/Driver.js';
import * as orders from '../../services/orders.js';
import { driverStats } from '../../services/driverStats.js';
import { Zone } from '../../models/Zone.js';
import { getSettings } from '../../models/Settings.js';
import * as dispatch from '../../services/dispatch.js';
import { rulesFor, contains as inZone } from '../../services/zones.js';
import { hasPoint, straightLineKm } from '../../services/distance.js';
import { isFresh } from '../../services/location.js';
import { licenceExpiry } from '../../services/verification.js';
import { billView, invoiceView } from '../../services/invoices.js';
import * as logistics from '../../services/logistics.js';
import { pendingView, historyView } from '../../services/logisticsChanges.js';
import { MAX_TRIP_KM } from '../../services/distance.js';
import { sendUpload } from '../../utils/sendUpload.js';
import { contains, pageLimit, requireId } from '../../utils/query.js';
import { HttpError, text, parseWholeNumber } from '../../utils/http.js';

const router = express.Router();

const openJobCodes = () => Job.distinct('orderId', { status: { $in: orders.OPEN_JOB } });

async function listFilter(filter) {
  switch (filter) {
    case 'needs-driver':
      return {
        cancelled: false,
        stage: { $in: [STAGE.BOOKED, STAGE.READY] },
        code: { $nin: await openJobCodes() },
      };
    case 'in-progress':
      return { cancelled: false, stage: { $gte: STAGE.PICKUP_ASSIGNED, $lte: STAGE.READY } };
    case 'out-for-delivery':
      return { cancelled: false, stage: STAGE.OUT_FOR_DELIVERY };
    case 'delivered':
      return { cancelled: false, stage: STAGE.DELIVERED };
    case 'outside-zone':
      return { outsideZone: true, cancelled: false, stage: { $lt: STAGE.DELIVERED } };
    case 'refunds':
      return { refundRequest: { $ne: null } };
    default:
      return {};
  }
}

const orderZone = (order) => (order.zone?.id ? Zone.findById(order.zone.id) : null);

/** An order in a zone can only go to a driver standing in it right now. */
const servesZone = (zone, driver) =>
  !zone || (isFresh(driver.location) && inZone(zone.boundary, driver.location));

/**
 * Online drivers in the order's zone, nearest first. The distance is to where the next trip starts:
 * the customer for a pickup, the shop for a delivery.
 */
async function driverChoices(order, drivers, statsFor) {
  const [settings, zone] = await Promise.all([
    getSettings(),
    orderZone(order),
  ]);
  const target =
    orders.legFor(order) === 'delivery' ? rulesFor(settings, zone, order.shop).billing.shop : order.location;

  return drivers
    .filter((driver) => !licenceExpiry(driver).expired && servesZone(zone, driver))
    .map((driver) => ({
      id: driver.id,
      name: driver.name,
      jobs: statsFor(driver._id).openJobs,
      km:
        hasPoint(target) && isFresh(driver.location)
          ? Math.round(straightLineKm(target, driver.location) * 10) / 10
          : null,
    }))
    .sort(
      (a, b) =>
        (a.km ?? Infinity) - (b.km ?? Infinity) || a.jobs - b.jobs || a.name.localeCompare(b.name),
    );
}

/** The driver shown against an order: nobody if the next trip is still unassigned. */
function shownDriver(order, covered) {
  const waiting = order.stage === STAGE.BOOKED || order.stage === STAGE.READY;
  if (!order.cancelled && waiting && !covered.has(order.code)) return '';
  return order.driverName;
}

const summary = (order, covered) => ({
  code: order.code,
  customerName: order.customerName,
  total: order.total,
  method: order.payment.method,
  stage: order.stage,
  shopStatus: shopStatus(order),
  // The detailed status and the customer's choices; orders from before have none saved.
  statusLabel: logistics.statusOf(order).label,
  pickupMethod: logistics.methodsOf(order).pickup,
  returnMethod: logistics.methodsOf(order).ret,
  cancelled: order.cancelled,
  driverName: shownDriver(order, covered),
  zone: order.zone?.name ?? '',
  shop: order.shop?.name ?? '',
  outsideZone: order.outsideZone,
  placedAt: order.placedAt,
  pickupDay: order.pickupDay ?? null,
  deliveryDay: order.deliveryDay ?? null,
});

router.get('/', async (req, res) => {
  const filter = await listFilter(text(req.query.filter));
  const q = text(req.query.q).replace(/^#/, '');
  if (q) {
    const match = contains(q);
    const digits = q.replace(/\D/g, '');
    filter.$or = [{ code: match }, { customerName: match }];
    if (digits.length >= 4) filter.$or.push({ phone: contains(digits) });
  }

  const [rows, total, covered] = await Promise.all([
    Order.find(filter).sort({ placedAt: -1 }).limit(pageLimit(req.query.limit)),
    Order.countDocuments(filter),
    openJobCodes(),
  ]);
  const coveredSet = new Set(covered);
  res.json({ orders: rows.map((order) => summary(order, coveredSet)), total });
});

async function findOrder(code) {
  const order = await Order.findOne({ code: text(code) });
  if (!order) throw new HttpError(404, 'Order not found');
  return order;
}

async function detail(order) {
  const [jobs, drivers, statsFor] = await Promise.all([
    Job.find({ orderId: order.code }).sort({ createdAt: -1 }),
    Driver.find({ status: 'approved', online: true }).sort({ name: 1 }),
    driverStats(),
  ]);
  const openJob = jobs.find((job) => orders.OPEN_JOB.includes(job.status));
  const covered = new Set(openJob ? [order.code] : []);
  const [tripDrivers, settings] = await Promise.all([
    Driver.find({ _id: { $in: jobs.map((job) => job.driver) } }).select('name phone'),
    getSettings(),
  ]);
  const driverOf = new Map(tripDrivers.map((driver) => [driver.id, driver]));

  return {
    ...summary(order, covered),
    area: order.area,
    address: order.address,
    phone: order.phone,
    service: order.service,
    pieces: order.pieces,
    instructions: order.instructions,
    // The codes the customer reads out at each hand-over.
    otp: { pickup: order.pickupOtp, delivery: order.deliveryOtp },
    schedule: {
      pickupDay: order.pickupDay ?? null,
      deliveryDay: order.deliveryDay ?? null,
      slot: settings.slots.find((s) => s.id === order.pickupSlot)?.label ?? '',
    },
    // The latest time each stage was reached.
    stageTimes: Object.fromEntries(order.stageTimes.map(({ stage, at }) => [stage, at])),
    shopAddress: order.shop?.address ?? '',
    pickupLeg: logistics.legView(order, 'pickup'),
    returnLeg: logistics.legView(order, 'return'),
    timeline: logistics.timeline(order),
    returnAssignment: order.returnAssignment?.state
      ? { state: order.returnAssignment.state, escalated: Boolean(order.returnAssignment.escalated) }
      : null,
    pendingChange: pendingView(order),
    changeHistory: historyView(order),
    adjustments: (order.adjustments ?? []).map((a) => a.toObject?.() ?? a),
    balanceDue: order.balanceDue ?? 0,
    collectionOtp: logistics.isSelfCollection(order),
    shopReceivedAt: order.shopReceivedAt ?? null,
    shopHandedAt: order.shopHandedAt ?? null,
    cancelReason: order.cancelReason ?? '',
    trips: jobs.map((job) => ({
      id: job.id,
      type: job.type,
      status: job.status,
      driverName: driverOf.get(String(job.driver))?.name ?? '',
      driverPhone: driverOf.get(String(job.driver))?.phone ?? '',
      offeredAt: job.createdAt,
      acceptedAt: job.acceptedAt ?? null,
      closedAt: job.closedAt ?? null,
      distanceKm: job.distanceKm ?? null,
      earning: job.earning,
      bags: job.bags,
      pieces: job.pieces,
      weightKg: job.weightKg,
      cashStatus: job.payment.cashStatus,
      collected: job.payment.collected,
      missedReason: job.missedReason ?? '',
    })),
    paid: order.payment.paid,
    items: order.items.map(({ name, qty, amount }) => ({ name, qty, amount })),
    // Orders placed before fees existed have no breakdown beyond subtotal and tax.
    bill: billView(order),
    invoiceNumber: order.invoice?.number ?? '',
    refunded: order.refunded,
    refundRequest: order.refundRequest,
    // Which trip a driver can be assigned to now, and the state of the current one.
    leg: orders.legFor(order),
    // Why a driver has or has not been found automatically.
    dispatch: openJob ? null : await dispatch.describe(order),
    openJob: openJob
      ? {
          auto: openJob.auto,
          offerExpiresAt: openJob.offerExpiresAt ?? null,
          type: openJob.type,
          status: openJob.status,
          driverId: openJob.driver,
          distanceSource: openJob.distanceSource ?? null,
          pay: openJob.payBreakdown(),
        }
      : null,
    proof: Object.fromEntries(
      ['pickup', 'delivery'].map((type) => [
        type,
        jobs.some((job) => job.type === type && job.status === 'done' && job.photo),
      ]),
    ),
    drivers: await driverChoices(order, drivers, statsFor),
  };
}

const respond = async (res, code) => res.json({ order: await detail(await findOrder(code)) });

router.get('/:code', (req, res) => respond(res, req.params.code));

router.get('/:code/invoice', async (req, res) => {
  const order = await findOrder(req.params.code);
  if (!order.invoice?.number) throw new HttpError(404, 'This order has no tax invoice');
  res.json({ invoice: invoiceView(order) });
});

/** The distance the admin typed, or undefined to have it measured. */
function typedDistance(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return undefined;
  const km = Math.round(Number(raw) * 10) / 10;
  if (!(km >= 0.1 && km <= MAX_TRIP_KM)) {
    throw new HttpError(400, `Distance must be between 0.1 and ${MAX_TRIP_KM} km`);
  }
  return km;
}

router.post('/:code/assign', async (req, res) => {
  const order = await findOrder(req.params.code);
  const driver = await Driver.findById(requireId(req.body?.driverId, 'Driver'));
  if (!driver || driver.status !== 'approved') throw new HttpError(409, 'This driver is not active');
  if (!driver.online) throw new HttpError(409, 'This driver is offline');
  if (licenceExpiry(driver).expired) {
    throw new HttpError(409, "This driver's licence has expired");
  }
  const zone = await orderZone(order);
  if (!servesZone(zone, driver)) {
    throw new HttpError(409, `This driver is not in ${zone.name} right now`);
  }
  await orders.assignDriver(order, driver, {
    distanceKm: typedDistance(req.body?.distanceKm),
    by: { actor: 'admin', actorId: req.admin._id ?? null, note: req.admin.email ?? '' },
  });
  await respond(res, order.code);
});

router.post('/:code/dispatch', async (req, res) => {
  const order = await findOrder(req.params.code);
  await dispatch.dispatchNow(order);
  await respond(res, order.code);
});

router.post('/:code/status', async (req, res) => {
  const stage = parseWholeNumber(req.body?.stage, { label: 'Status', min: 0, max: STAGES.length - 1 });
  const order = await findOrder(req.params.code);
  await orders.setStage(order, stage);
  await respond(res, order.code);
});

router.post('/:code/cancel', async (req, res) => {
  const order = await findOrder(req.params.code);
  await orders.cancelOrder(order);
  await respond(res, order.code);
});

router.post('/:code/refund', async (req, res) => {
  const order = await findOrder(req.params.code);
  const left = order.total - order.refunded;
  if (left < 1) throw new HttpError(409, 'This order is already fully refunded');
  const amount = parseWholeNumber(req.body?.amount, { label: 'Refund', min: 1, max: left });
  const reason = text(req.body?.reason);
  if (!reason || reason.length > 200) throw new HttpError(400, 'Enter a reason (up to 200 characters)');
  await orders.refundOrder(order, amount, reason);
  await respond(res, order.code);
});

router.post('/:code/refund-request/reject', async (req, res) => {
  const order = await findOrder(req.params.code);
  if (!order.refundRequest) throw new HttpError(409, 'There is no open refund request');
  order.refundRequest = null;
  await order.save();
  await respond(res, order.code);
});

router.get('/:code/photos/:type', async (req, res) => {
  const job = await Job.findOne({
    orderId: text(req.params.code),
    type: text(req.params.type),
    status: 'done',
    photo: { $exists: true },
  }).sort({ closedAt: -1 });
  if (!job) throw new HttpError(404, 'No photo yet');
  await sendUpload(res, path.posix.normalize(job.photo));
});

export default router;
