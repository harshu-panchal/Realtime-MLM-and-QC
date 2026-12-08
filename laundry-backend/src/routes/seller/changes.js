/**
 * Seller → a booking → pickup and return changes: answer a customer's request,
 * or propose a change the customer must approve (e.g. delivery is no longer possible).
 */
const express = require('express');
const { Order } = require('../../models/Order');
const changes = require('../../services/logisticsChanges');
const { HttpError, text } = require('../../utils/http');

const router = express.Router({ mergeParams: true });

async function findOrder(req) {
  if (req.shop.status !== 'approved') throw new HttpError(403, 'This opens after admin approval');
  const order = await Order.findOne({ code: text(req.params.code), 'shop.id': req.shop._id });
  if (!order) throw new HttpError(404, 'Order not found');
  return order;
}

const respond = (res, order, extra = {}) =>
  res.json({ ...extra, pending: changes.pendingView(order), history: changes.historyView(order) });

router.get('/', async (req, res) => respond(res, await findOrder(req)));

router.post('/preview', async (req, res) => {
  res.json({ change: await changes.preview(await findOrder(req), 'seller', req.body) });
});

/** A proposal always waits for the customer. */
router.post('/', async (req, res) => {
  const { order } = await changes.request(await findOrder(req), 'seller', req.body);
  respond(res.status(201), order);
});

router.post('/:id/approve', async (req, res) => {
  const order = await changes.decide(await findOrder(req), 'seller', req.params.id, true);
  respond(res, order);
});

router.post('/:id/reject', async (req, res) => {
  const order = await changes.decide(await findOrder(req), 'seller', req.params.id, false, { note: req.body?.note });
  respond(res, order);
});

router.post('/:id/withdraw', async (req, res) => {
  respond(res, await changes.withdraw(await findOrder(req), 'seller', req.params.id));
});

module.exports = router;
