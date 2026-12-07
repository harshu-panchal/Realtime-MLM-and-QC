/** Seller panel → a booking → Driver Assignment. */
const express = require('express');
const { Order } = require('../../models/Order');
const assignment = require('../../services/assignment');
const broadcast = require('../../services/broadcast');
const { HttpError, text } = require('../../utils/http');

const router = express.Router({ mergeParams: true });

async function findOrder(req) {
  if (req.shop.status !== 'approved') throw new HttpError(403, 'This opens after admin approval');
  const order = await Order.findOne({ code: text(req.params.code), 'shop.id': req.shop._id });
  if (!order) throw new HttpError(404, 'Order not found');
  return order;
}

const respond = async (req, res, order) => res.json(await assignment.view(order, req.shop));

router.get('/', async (req, res) => {
  const order = await findOrder(req);
  if (!order.assignment?.state) throw new HttpError(404, 'This booking does not use seller assignment');
  await respond(req, res, order);
});

router.post('/estimate', async (req, res) => {
  const order = await findOrder(req);
  const minutes = Number(text(req.body?.minutes));
  await assignment.setEstimate(order, minutes);
  await respond(req, res, await Order.findById(order._id));
});

router.post('/personal', async (req, res) => {
  const order = await findOrder(req);
  await assignment.assignPersonal(order, req.shop, text(req.body?.linkId));
  await respond(req, res, await Order.findById(order._id));
});

router.post('/broadcast', async (req, res) => {
  const order = await findOrder(req);
  await broadcast.start(order, req.shop);
  await respond(req, res, await Order.findById(order._id));
});

router.post('/broadcast/cancel', async (req, res) => {
  const order = await findOrder(req);
  await broadcast.cancel(order);
  await respond(req, res, await Order.findById(order._id));
});

module.exports = router;
