/** Admin: broadcast history, bookings no driver took, and the assignment audit trail. */
import express from 'express';
import { ZoneBroadcast } from '../../models/ZoneBroadcast.js';
import { Order, STAGE } from '../../models/Order.js';
import { JobEvent } from '../../models/JobEvent.js';
import * as trips from '../../services/trips.js';
import { pageLimit } from '../../utils/query.js';
import { Driver } from '../../models/Driver.js';
import { SellerDriverLink } from '../../models/SellerDriverLink.js';
import { Job } from '../../models/Job.js';
import { OPEN_JOB } from '../../services/orders.js';
import * as verification from '../../services/verification.js';
import * as rules from '../../services/assignmentSettings.js';
import { requireId } from '../../utils/query.js';
import { HttpError, text } from '../../utils/http.js';

const router = express.Router();

router.get('/broadcasts', async (req, res) => {
  const status = text(req.query.status);
  const filter = status ? { status } : {};
  const limit = pageLimit(req.query.limit);
  const [rows, total] = await Promise.all([
    ZoneBroadcast.find(filter).sort({ createdAt: -1 }).limit(limit).populate('acceptedDriver', 'name phone'),
    ZoneBroadcast.countDocuments(filter),
  ]);
  res.json({
    total,
    broadcasts: rows.map((b) => ({
      id: b.id,
      booking: b.orderCode,
      attempt: b.attempt,
      status: b.status,
      drivers: b.targets.length,
      startedAt: b.startedAt,
      expiresAt: b.expiresAt,
      closedAt: b.closedAt ?? null,
      closeReason: b.closeReason || null,
      acceptedBy: b.acceptedDriver ? { name: b.acceptedDriver.name, phone: b.acceptedDriver.phone } : null,
    })),
  });
});

/** Bookings whose broadcast failed or whose seller window ended, with no driver found. */
router.get('/escalations', async (_req, res) => {
  const orders = await Order.find({
    cancelled: false,
    $or: [
      { stage: STAGE.BOOKED, 'assignment.escalated': true },
      { stage: STAGE.READY, 'returnAssignment.escalated': true },
    ],
  }).sort({ placedAt: 1 });
  res.json({
    bookings: orders.map((o) => ({
      code: o.code,
      shop: o.shop?.name ?? '',
      area: o.area,
      pickupDay: o.pickupDay ?? null,
      // Which trip no driver took: the pickup, or the return delivery.
      trip: o.stage === STAGE.READY ? 'delivery' : 'pickup',
      state: (o.stage === STAGE.READY ? o.returnAssignment : o.assignment).state,
      broadcasts: (o.stage === STAGE.READY ? o.returnAssignment : o.assignment).broadcastCount,
    })),
  });
});

/**
 * The audit trail of one booking: assignment decisions and every trip status
 * change, oldest first. `?leg=pickup|delivery` keeps only that trip's rows.
 */
router.get('/history/:code', async (req, res) => {
  const filter = { orderCode: text(req.params.code) };
  const leg = text(req.query.leg);
  if (leg) filter.leg = leg;
  const events = await JobEvent.find(filter).sort({ at: 1, _id: 1 }).limit(500).populate('driver', 'name phone');
  res.json({
    events: events.map((e) => ({
      action: e.action,
      kind: e.action === 'trip_status' ? 'trip' : 'assignment',
      leg: e.leg ?? null,
      job: e.job ? String(e.job) : null,
      from: e.from ?? null,
      to: e.to ?? null,
      label: e.action === 'trip_status' && e.leg ? trips.labelFor(e.leg, e.to) : null,
      actor: e.actorType,
      actorId: e.actorId ? String(e.actorId) : null,
      driver: e.driver?.name ? { id: e.driver.id, name: e.driver.name, phone: e.driver.phone } : null,
      location: e.location ? { lat: e.location.lat, lng: e.location.lng } : null,
      note: e.note || null,
      at: e.at,
    })),
  });
});

/** The driver and assignment rules, and who changed them. */
router.get('/settings', async (_req, res) => {
  res.json({ ...(await rules.read()), audit: await rules.audit() });
});

router.put('/settings', async (req, res) => {
  const saved = await rules.update(req.body, req.admin.email);
  res.json({ ...saved, audit: await rules.audit() });
});

/**
 * Every driver with the kind of work they do. A driver is "personal" while a
 * seller has them linked, and "independent" otherwise. Filtering is on the screen.
 */
router.get('/drivers', async (_req, res) => {
  const [drivers, links, open] = await Promise.all([
    Driver.find().sort({ createdAt: -1 }).limit(1000),
    SellerDriverLink.find({ status: 'active' }).populate('shop', 'name'),
    Job.aggregate([{ $match: { status: { $in: OPEN_JOB } } }, { $group: { _id: '$driver', count: { $sum: 1 } } }]),
  ]);
  const busy = new Map(open.map((row) => [String(row._id), row.count]));
  const sellersOf = new Map();
  for (const link of links) {
    if (!link.driver) continue;
    const list = sellersOf.get(String(link.driver)) ?? [];
    list.push(link.shop?.name ?? 'A shop');
    sellersOf.set(String(link.driver), list);
  }

  res.json({
    drivers: drivers.map((d) => {
      const sellers = sellersOf.get(d.id) ?? [];
      const state = verification.stateOf(d);
      return {
        id: d.id,
        name: d.name,
        phone: d.phone,
        // pending | verified | rejected | suspended
        review: d.status === 'blocked' ? 'suspended' : d.status === 'approved' ? 'verified' : state === 'rejected' ? 'rejected' : 'pending',
        kind: sellers.length ? 'personal' : 'independent',
        sellers,
        online: Boolean(d.online),
        laundryEnabled: d.laundryEnabled !== false,
        activeBookings: busy.get(d.id) ?? 0,
        vehicle: { type: d.vehicle?.type ?? '', plate: d.vehicle?.plate ?? '' },
      };
    }),
  });
});

/** Whether a driver takes laundry trips at all. */
router.post('/drivers/:id/service', async (req, res) => {
  const driver = await Driver.findById(requireId(req.params.id, 'Driver'));
  if (!driver) throw new HttpError(404, 'Driver not found');
  const { laundryEnabled } = req.body ?? {};
  const changes = {};

  if (laundryEnabled !== undefined) {
    if (typeof laundryEnabled !== 'boolean') throw new HttpError(400, 'Invalid request');
    changes.laundryEnabled = { from: driver.laundryEnabled !== false, to: laundryEnabled };
    driver.laundryEnabled = laundryEnabled;
  }
  if (!Object.keys(changes).length) throw new HttpError(400, 'Nothing to change');

  await driver.save();
  await rules.record(req.admin.email, 'driver_service_updated', { driver: driver.id, ...changes });
  res.json({ ok: true });
});

export default router;
