import express from 'express';
import mongoose from 'mongoose';
import { Job } from '../../models/Job.js';
import { Order } from '../../models/Order.js';
import { isFresh } from '../../services/location.js';
import { estimateRoadKm } from '../../services/distance.js';
import { upload } from '../../middleware/upload.js';
import { syncFromJob } from '../../services/orders.js';
import * as trips from '../../services/trips.js';
import * as logistics from '../../services/logistics.js';
import { addItemsAtPickup, addOnCatalog, canAddOnPickup } from '../../services/orderAddOns.js';
import { licenceExpiry } from '../../services/verification.js';
import { checkFile, saveFile, removeFile } from '../../utils/files.js';
import { dayKey, atTime, addDays } from '../../utils/time.js';
import { HttpError, text, parseWholeNumber } from '../../utils/http.js';
import * as __driverCancel from '../../services/driverCancel.js';

const MAX_OTP_ATTEMPTS = 5;
const OTP_LOCK_MS = 15 * 60 * 1000;
const IN_HAND = ['picked_up', 'heading_to_drop', 'arrived_at_drop'];
const MISSED_REASONS =['Customer unavailable', 'Wrong address', 'Customer asked to reschedule'];

const router = express.Router();

router.param('id', (req, _res, next, id) => {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Job not found');
  next();
});

const ownJob = (req) => ({ _id: req.params.id, driver: req.driver._id });

/** Leaves out automatic requests whose time to answer has passed. */
const stillOpen = () => ({
  $or: [{ offerExpiresAt: null }, { offerExpiresAt: { $gt: new Date() } }],
});

/** Every stop of the bulk run this job belongs to, in route order, or null if
 * it was assigned on its own. Lets the driver app show the whole run at once. */
async function routeStops(job) {
  if (!job.route?.id) return null;
  const siblings = await Job.find({ 'route.id': job.route.id }).sort({ 'route.seq': 1 }).select(
    'route orderId type status tripStatus customer pieces',
  );
  return siblings.map((s) => ({
    id: s.id,
    seq: s.route.seq,
    code: s.orderId,
    current: s.id === job.id,
    address: s.customer?.address ?? '',
    pieces: s.pieces,
    status: s.status,
    trip: trips.current(s),
  }));
}

async function findAssignedJob(req) {
  const job = await Job.findOne(ownJob(req));
  if (!job) throw new HttpError(404, 'Job not found');
  if (job.status !== 'assigned') throw new HttpError(409, 'This job is not open any more');
  return job;
}

router.get('/dashboard', async (req, res) => {
  const driver = req.driver._id;
  const today = dayKey();
  const closedToday = {
    $gte: atTime(today),
    $lt: atTime(addDays(today, 1)),
  };

  const [open, done, missed, offer, carrying] = await Promise.all([
    Job.find({ driver, status: 'assigned' }).sort({ dueAt: 1 }),
    Job.countDocuments({ driver, status: 'done', closedAt: closedToday }),
    Job.countDocuments({ driver, status: 'missed', closedAt: closedToday }),
    req.driver.online
      ? Job.findOne({ driver, status: 'offered', ...stillOpen() }).sort({ createdAt: 1 })
      : null,
    // Pickups whose clothes the driver still has, on the way to the shop.
    Job.find({ driver, type: 'pickup', status: 'done', tripStatus: { $in: IN_HAND } }).sort({ closedAt: 1 }),
  ]);

  const ofType = (type) => open.filter((job) => job.type === type).map((job) => job.toClient());
  const withShopDistance = async (job) =>
    job
      ? { ...job.toClient(), shopDistanceKm: estimateRoadKm(req.driver.location, job.shop), routeStops: await routeStops(job) }
      : null;

  res.json({
    driver: req.driver.toClient(),
    today,
    stats: { assigned: open.length + done + missed, pending: open.length, done },
    offer: await withShopDistance(offer),
    pickups: ofType('pickup'),
    deliveries: ofType('delivery'),
    toShop: carrying.map((job) => job.toClient()),
  });
});

/** The driver says where the trip has got to: on the way, or arrived. */
router.post('/:id/trip', async (req, res) => {
  const job = await trips.driverStep(req.driver, req.params.id, text(req.body?.status), req.body);
  res.json({ job: job.toClient() });
});

router.get('/:id', async (req, res) => {
  const job = await Job.findOne(ownJob(req));
  if (!job) throw new HttpError(404, 'Job not found');
  const order = await Order.findOne({ code: job.orderId }).select(
    'liveLocation items addOns subtotal total balanceDue finalPayable payment stage cancelled',
  );
  const items = (order?.items ?? []).map(({ name, qty }) => ({ name, qty }));
  // The customer's live position, only while this driver is on the trip.
  let customerLive = null;
  if (job.status === 'assigned' && isFresh(order?.liveLocation)) {
    const { lat, lng, at } = order.liveLocation;
    customerLive = { lat, lng, at };
  }
  res.json({
    job: { ...job.toClient(), shopDistanceKm: estimateRoadKm(req.driver.location, job.shop), routeStops: await routeStops(job) },
    customerLive,
    items,
    addOns: order?.addOns ?? [],
    canAddOns: canAddOnPickup(order, job),
    total: order?.total ?? 0,
    cashDue: order ? logistics.cashDue(order) : 0,
  });
});

router.get('/:id/addons/catalog', async (req, res) => {
  const job = await findAssignedJob(req);
  const order = await Order.findOne({ code: job.orderId });
  if (!canAddOnPickup(order, job)) {
    throw new HttpError(409, 'Extra items can be added once you have arrived at the customer');
  }
  res.json({ items: await addOnCatalog(order) });
});

router.post('/:id/addons', async (req, res) => {
  const job = await findAssignedJob(req);
  const order = await Order.findOne({ code: job.orderId });
  if (!order) throw new HttpError(404, 'Order not found');
  const { order: updated, job: updatedJob, delta } = await addItemsAtPickup(order, req.body?.items, {
    actor: 'driver',
    actorId: req.driver._id,
  });
  res.json({
    ok: true,
    addedDelta: delta,
    job: { ...updatedJob.toClient(), shopDistanceKm: estimateRoadKm(req.driver.location, updatedJob.shop) },
    items: updated.items.map(({ serviceId, name, qty, price, amount, unit }) => ({
      id: serviceId,
      name,
      qty,
      price,
      amount,
      unit,
    })),
    addOns: updated.addOns ?? [],
    pieces: updated.pieces,
    total: updated.total,
    cashDue: logistics.cashDue(updated),
  });
});

async function answerOffer(req, update) {
  const job = await Job.findOneAndUpdate({ ...ownJob(req), status: 'offered', ...stillOpen() }, update, {
    returnDocument: 'after',
  });
  if (!job) throw new HttpError(409, 'This request is no longer available');
  await syncFromJob(job);
  return job;
}

router.post('/:id/accept', async (req, res) => {
  if (!req.driver.online) throw new HttpError(409, 'Go online to accept requests');
  if (licenceExpiry(req.driver).expired) {
    throw new HttpError(409, 'Your driving licence has expired. Upload the renewed licence.');
  }
  const job = await answerOffer(req, { status: 'assigned', acceptedAt: new Date() });
  res.json({ job: job.toClient() });
});

router.post('/:id/decline', async (req, res) => {
  const job = await answerOffer(req, { status: 'declined', current: false, closedAt: new Date() });
  res.json({ job: job.toClient() });
});

/** Whole minutes remaining on a future OTP lock, or 0 when not actively locked. */
function lockMinutesLeft(lockedUntil, now = Date.now()) {
  const ms = lockedUntil ? lockedUntil.getTime() - now : 0;
  return ms > 0 ? Math.max(1, Math.ceil(ms / 60000)) : 0;
}

/** Counts the attempt first, so parallel guesses cannot get past the limit. */
async function checkCustomerOtp(req, otp) {
  const now = new Date();
  const job = await Job.findOneAndUpdate(
    {
      ...ownJob(req),
      status: 'assigned',
      $and: [
        { $or: [{ otpAttempts: null }, { otpAttempts: { $lt: MAX_OTP_ATTEMPTS } }] },
        { $or: [{ otpLockedUntil: null }, { otpLockedUntil: { $lte: now } }] },
      ],
    },
    { $inc: { otpAttempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!job) {
    const current = await Job.findOne(ownJob(req)).select('status otpAttempts otpLockedUntil');
    if (!current) throw new HttpError(404, 'Job not found');
    if (current.status !== 'assigned') throw new HttpError(409, 'This job is not open any more');
    const minutes = lockMinutesLeft(current.otpLockedUntil, now.getTime());
    if (minutes > 0) {
      throw new HttpError(429, `Too many wrong OTPs. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
    }
    if ((current.otpAttempts ?? 0) >= MAX_OTP_ATTEMPTS && !current.otpLockedUntil) {
      await Job.updateOne(
        { _id: current._id, otpAttempts: { $gte: MAX_OTP_ATTEMPTS }, otpLockedUntil: null },
        { otpAttempts: 0, otpLockedUntil: new Date(now.getTime() + OTP_LOCK_MS) },
      );
      throw new HttpError(429, 'Too many wrong OTPs. Try again in 15 minutes.');
    }
    if (current.otpLockedUntil && current.otpLockedUntil <= now && (current.otpAttempts ?? 0) >= MAX_OTP_ATTEMPTS) {
      await Job.updateOne({ _id: current._id }, { otpAttempts: 0, otpLockedUntil: null });
    }
    throw new HttpError(409, 'Could not verify the OTP right now. Please try again.');
  }

  // The job's otp is a copy taken when it was assigned. Check the order's
  // current code instead, so a customer reading today's code off their app
  // is never rejected because of a stale copy; keep the job's copy in step.
  const order = await Order.findOne({ code: job.orderId }).select('pickupOtp deliveryOtp');
  const current = order && (job.type === 'pickup' ? order.pickupOtp : order.deliveryOtp);
  if (current && current !== job.otp) await Job.updateOne({ _id: job._id }, { otp: current });
  if ((current ?? job.otp) === otp) {
    if (job.otpAttempts || job.otpLockedUntil) {
      await Job.updateOne({ _id: job._id }, { otpAttempts: 0, otpLockedUntil: null });
    }
    return;
  }

  if (job.otpAttempts >= MAX_OTP_ATTEMPTS) {
    await Job.updateOne(
      { _id: job._id },
      { otpAttempts: 0, otpLockedUntil: new Date(Date.now() + OTP_LOCK_MS) },
    );
    throw new HttpError(429, 'Too many wrong OTPs. Try again in 15 minutes.');
  }
  throw new HttpError(400, 'That OTP is not correct. Check with the customer.');
}

function readPickupCount(body) {
  return {
    bags: parseWholeNumber(body?.bags, { label: 'Bags', min: 1, max: 50 }),
    pieces: parseWholeNumber(body?.pieces, { label: 'Pieces', min: 1, max: 500 }),
    weightKg: parseWholeNumber(body?.weightKg, { label: 'Weight', min: 0, max: 200 }),
  };
}

function readCash(job, body) {
  const { method, amount } = job.payment;
  if (method !== 'cod') return {};

  const cashStatus = text(body?.cashStatus);
  if (cashStatus === 'collected') return cashUpdate(cashStatus, amount);
  if (cashStatus === 'not_paid') return cashUpdate(cashStatus, 0);
  if (cashStatus === 'partial') {
    const collected = parseWholeNumber(body?.collected, {
      label: 'Cash received',
      min: 1,
      max: amount - 1,
    });
    return cashUpdate(cashStatus, collected);
  }
  throw new HttpError(400, 'Say whether the cash was collected');
}

const cashUpdate = (cashStatus, collected) => ({
  'payment.cashStatus': cashStatus,
  'payment.collected': collected,
});

router.post('/:id/complete', upload.single('photo'), async (req, res) => {
  const job = await findAssignedJob(req);
  const routeBlocked = await trips.routeBlock(job);
  if (routeBlocked) throw new HttpError(409, routeBlocked);

  if (job.type === 'delivery' && job.shop?.name) {
    const order = await Order.findOne({ code: job.orderId }).select('shopHandedAt');
    if (!order?.shopHandedAt) throw new HttpError(409, 'Ask the shop to confirm it handed you the clothes');
  }

  // Validate everything else first so a typo elsewhere does not use up an OTP attempt.
  const details = job.type === 'pickup' ? readPickupCount(req.body) : readCash(job, req.body);
  checkFile(req.file);
  const otp = text(req.body?.otp);
  if (!/^\d{4}$/.test(otp)) throw new HttpError(400, 'Enter the 4-digit OTP');

  await checkCustomerOtp(req, otp);

  const photo = await saveFile(req.file, `jobs/${job.id}`);
  const closedAt = new Date();
  const completed = await Job.findOneAndUpdate(
    { ...ownJob(req), status: 'assigned' },
    { ...details, photo, status: 'done', closedAt, onTime: closedAt <= job.dueAt },
    { returnDocument: 'after' },
  );
  if (!completed) {
    await removeFile(photo);
    throw new HttpError(409, 'This job is not open any more');
  }
  await syncFromJob(completed);
  res.json({ job: completed.toClient() });
});

/** Gives an accepted pickup back to the seller, within the admin's daily limit. */
router.post('/:id/cancel', async (req, res) => {
  const job = await __driverCancel.cancel(req.driver, req.params.id, req.body?.reason);
  res.json({ job: job.toClient() });
});

router.post('/:id/missed', async (req, res) => {
  const reason = text(req.body?.reason);
  if (!MISSED_REASONS.includes(reason)) throw new HttpError(400, 'Choose a reason');

  const job = await Job.findOneAndUpdate(
    { ...ownJob(req), status: 'assigned' },
    { status: 'missed', current: false, missedReason: reason, closedAt: new Date() },
    { returnDocument: 'after' },
  );
  if (!job) throw new HttpError(409, 'This job is not open any more');
  await syncFromJob(job);
  res.json({ job: job.toClient() });
});

router.lockMinutesLeft = lockMinutesLeft;
router.checkCustomerOtp = checkCustomerOtp;

export default router;
