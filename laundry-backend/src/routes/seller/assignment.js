/**
 * Seller panel → a booking → Driver Assignment, for one trip. Mounted twice:
 * /orders/:code/assignment for the pickup and /orders/:code/return-assignment
 * for the return delivery.
 */
const express = require('express');
const { Order } = require('../../models/Order');
const assignment = require('../../services/assignment');
const broadcast = require('../../services/broadcast');
const { HttpError, text } = require('../../utils/http');

function makeRouter(leg = 'pickup') {
  const router = express.Router({ mergeParams: true });

  async function findOrder(req) {
    if (req.shop.status !== 'approved') throw new HttpError(403, 'This opens after admin approval');
    const order = await Order.findOne({ code: text(req.params.code), 'shop.id': req.shop._id });
    if (!order) throw new HttpError(404, 'Order not found');
    return order;
  }

  /** Any assignment step is the shop acting on the booking. */
  const accepted = (order) =>
    Order.updateOne({ _id: order._id, sellerAcceptedAt: null }, { sellerAcceptedAt: new Date() });

  const respond = async (req, res, order) => res.json(await assignment.view(order, req.shop, leg));
  const fresh = (order) => Order.findById(order._id);

  router.get('/', async (req, res) => {
    const order = await findOrder(req);
    if (!assignment.stateOf(order, leg)?.state) {
      throw new HttpError(404, 'This booking does not use seller assignment for this trip');
    }
    await respond(req, res, order);
  });

  router.post('/estimate', async (req, res) => {
    const order = await findOrder(req);
    const minutes = Number(text(req.body?.minutes));
    await assignment.setEstimate(order, minutes, leg);
    await accepted(order);
    await respond(req, res, await fresh(order));
  });

  router.post('/personal', async (req, res) => {
    const order = await findOrder(req);
    await assignment.assignPersonal(order, req.shop, text(req.body?.linkId), leg);
    await accepted(order);
    await respond(req, res, await fresh(order));
  });

  router.post('/broadcast', async (req, res) => {
    const order = await findOrder(req);
    await broadcast.start(order, req.shop, { leg });
    await accepted(order);
    await respond(req, res, await fresh(order));
  });

  router.post('/broadcast/cancel', async (req, res) => {
    const order = await findOrder(req);
    await broadcast.cancel(order, leg);
    await respond(req, res, await fresh(order));
  });

  return router;
}

module.exports = makeRouter('pickup');
module.exports.makeRouter = makeRouter;
