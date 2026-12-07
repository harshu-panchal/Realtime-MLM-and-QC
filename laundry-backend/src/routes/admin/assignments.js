/** Admin: broadcast history, bookings no driver took, and the assignment audit trail. */
const express = require('express');
const { ZoneBroadcast } = require('../../models/ZoneBroadcast');
const { Order, STAGE } = require('../../models/Order');
const { JobEvent } = require('../../models/JobEvent');
const trips = require('../../services/trips');
const { pageLimit } = require('../../utils/query');
const { text } = require('../../utils/http');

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
      zone: b.zoneName,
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
    stage: STAGE.BOOKED,
    'assignment.escalated': true,
  }).sort({ placedAt: 1 });
  res.json({
    bookings: orders.map((o) => ({
      code: o.code,
      shop: o.shop?.name ?? '',
      zone: o.zone?.name ?? '',
      area: o.area,
      pickupDay: o.pickupDay ?? null,
      state: o.assignment.state,
      broadcasts: o.assignment.broadcastCount,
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

module.exports = router;
