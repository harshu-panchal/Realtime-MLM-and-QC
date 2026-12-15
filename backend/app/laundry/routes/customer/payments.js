import express from 'express';
import { getSettings } from '../../models/Settings.js';
import { initiateOnlineOrder, verifyOnlinePayment, failOnlinePayment } from '../../services/checkout.js';
import { billView } from '../../services/invoices.js';

const router = express.Router();

function orderSummary(order, slots) {
  const delivered = order.stage === 6;
  const times = {};
  for (const { stage, at } of order.stageTimes ?? []) times[stage] = at;
  return {
    code: order.code,
    status: order.cancelled ? 'cancelled' : delivered ? 'delivered' : 'active',
    stage: order.stage,
    times,
    service: order.service,
    pieces: order.pieces,
    items: order.items.map(({ serviceId, name, category, unit, qty, amount, isOfferEligible }) => ({
      id: serviceId,
      name,
      category,
      unit,
      qty,
      amount,
      isOfferEligible,
    })),
    bill: billView(order),
    payment: order.payment.method,
    paid: order.payment.paid,
    refunded: order.refunded,
    refundRequested: Boolean(order.refundRequest),
    placedAt: order.placedAt,
    pickupDay: order.pickupDay ?? null,
    deliveryDay: order.deliveryDay ?? null,
    slotLabel: slots.find((s) => s.id === order.pickupSlot)?.label ?? '',
    address: order.address,
    area: order.area,
    zone: order.zone?.name ?? null,
    outsideZone: order.outsideZone,
    driverName: order.driverName,
    otp:
      order.cancelled || delivered
        ? null
        : order.stage < 2
          ? { type: 'pickup', code: order.pickupOtp }
          : { type: 'delivery', code: order.deliveryOtp },
    hasInvoice: Boolean(order.invoice?.number),
    canCancel: !order.cancelled && order.stage < 2,
    canRequestRefund: false,
  };
}

router.post('/initiate', async (req, res) => {
  const result = await initiateOnlineOrder(req.customer, req.body);
  if (result.completedImmediately) {
    const { slots } = await getSettings();
    const views = (result.orders ?? [result.order]).map((o) => orderSummary(o, slots));
    return res.status(201).json({
      completedImmediately: true,
      order: views[0],
      orders: views,
    });
  }
  return res.status(201).json(result);
});

router.post('/verify', async (req, res) => {
  const { order, orders, duplicate } = await verifyOnlinePayment(req.customer, req.body);
  const { slots } = await getSettings();
  const views = (orders ?? [order]).map((o) => orderSummary(o, slots));
  res.status(duplicate ? 200 : 201).json({
    verified: true,
    duplicate,
    order: views[0],
    orders: views,
  });
});

router.post('/fail', async (req, res) => {
  const outcome = await failOnlinePayment(req.customer, req.body);
  res.json(outcome);
});

export default router;
