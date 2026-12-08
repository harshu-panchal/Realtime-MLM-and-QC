/** The in-app notification history of one signed-in person, for any of the apps. */
const express = require('express');
const mongoose = require('mongoose');
const { AppNotification } = require('../models/AppNotification');

const LIMIT = 50;

/** `owner` reads the signed-in person's id from the request. */
function inboxRouter(audience, owner) {
  const router = express.Router();
  const mine = (req) => ({ audience, owner: owner(req) });

  router.get('/', async (req, res) => {
    const before = req.query.before ? new Date(String(req.query.before)) : null;
    const filter = { ...mine(req), ...(before && !Number.isNaN(before.getTime()) && { createdAt: { $lt: before } }) };
    const [rows, unread] = await Promise.all([
      AppNotification.find(filter).sort({ createdAt: -1 }).limit(LIMIT),
      AppNotification.countDocuments({ ...mine(req), readAt: null }),
    ]);
    res.json({
      unread,
      notifications: rows.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        link: n.link,
        orderCode: n.orderCode || null,
        read: Boolean(n.readAt),
        at: n.createdAt,
      })),
    });
  });

  /** Marks some ({ ids }) or all as read. */
  router.post('/read', async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => mongoose.isValidObjectId(id)) : null;
    await AppNotification.updateMany(
      { ...mine(req), readAt: null, ...(ids && { _id: { $in: ids } }) },
      { readAt: new Date() },
    );
    res.status(204).end();
  });

  return router;
}

module.exports = { inboxRouter };
