/** Admin: broadcast history, bookings no driver took, and the assignment audit trail. */
const express = require('express');
const { ZoneBroadcast } = require('../../models/ZoneBroadcast');
const { Order, STAGE } = require('../../models/Order');
const { JobEvent } = require('../../models/JobEvent');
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

router.get('/history/:code', async (req, res) => {
  const events = await JobEvent.find({ orderCode: text(req.params.code) }).sort({ at: 1 }).limit(500);
  res.json({
    events: events.map((e) => ({
      action: e.action,
      from: e.from ?? null,
      to: e.to ?? null,
      actor: e.actorType,
      note: e.note || null,
      at: e.at,
    })),
  });
});

module.exports = router;
