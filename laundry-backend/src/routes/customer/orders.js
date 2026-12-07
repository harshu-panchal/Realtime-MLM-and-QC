const express = require('express');
const { Order, STAGE, shopStatus } = require('../../models/Order');
const { Service, SERVICE_CATEGORIES } = require('../../models/Catalog');
const { Job } = require('../../models/Job');
const { Driver } = require('../../models/Driver');
const { getSettings } = require('../../models/Settings');
const { quote, placeOrder, findAddress } = require('../../services/checkout');
const { activeZones, placeIn, rulesFor } = require('../../services/zones');
const { fullDays } = require('../../services/capacity');
const { hasPoint } = require('../../services/distance');
const { shopServices, summary, shopsIn, openShop } = require('../../services/shops');
const { isFresh, readPoint } = require('../../services/location');
const { tripView } = require('../../services/trips');
const { dayKey } = require('../../utils/time');
const { cancelOrder } = require('../../services/orders');
const { billView, invoiceView } = require('../../services/invoices');
const { HttpError, text } = require('../../utils/http');

const LIST_LIMIT = 100;

const router = express.Router();

const openSlots = (slots, full = {}) =>
  slots
    .filter((s) => s.open)
    .map(({ id, label, start }) => ({ id, label, start, fullDays: full[id] ?? [] }));

/** Partner shops in the zone of one of the customer's addresses. */
router.get('/shops', async (req, res) => {
  const address = findAddress(req.customer, req.query.addressId);
  const zones = await activeZones();
  const { zone } = placeIn(zones, address?.location);
  const available = await shopsIn(zones, zone);
  res.json({ shops: available.map(({ shop, categories }) => summary(shop, categories)) });
});

// With ?shopId, the price list is that shop's own.
router.get('/catalog', async (req, res) => {
  const shop = text(req.query.shopId) ? await openShop(text(req.query.shopId)) : null;
  const [services, settings, zones, shopList] = await Promise.all([
    Service.find({ available: true }).sort({ _id: 1 }),
    getSettings(),
    activeZones(),
    shop ? shopServices(shop) : null,
  ]);
  const full = await fullDays(settings.slots);
  // Minimum order and pickup times for each saved address, by its zone.
  const areas = req.customer.addresses.map((address) => {
    const { zone, outside } = placeIn(zones, address.location);
    const rules = rulesFor(settings, zone);
    return [
      address.id,
      {
        zone: zone?.name ?? null,
        outside,
        pinned: hasPoint(address.location),
        minOrder: rules.minOrder,
        slots: openSlots(rules.slots, full),
      },
    ];
  });
  const list = shop
    ? shopList
    : services.map((s) => ({ id: s.id, category: s.category, name: s.name, unit: s.pricingModel, price: s.price }));
  // A shop's categories are resolved from its active SellerServices and any unmigrated legacy categories.
  const shopCategories =
    shop &&
    [
      ...new Map(
        list.map((s) => [
          s.category,
          { id: s.category, label: s.categoryName, type: s.serviceType, imageUrl: s.categoryImageUrl || '' },
        ]),
      ).values(),
    ];
  res.json({
    categories: shop ? Object.fromEntries(shopCategories.map((c) => [c.id, c.label])) : SERVICE_CATEGORIES,
    shop: shop ? summary(shop, shopCategories.map((c) => c.label)) : null,
    ...(shop && { shopCategories }),
    services: list,
    slots: openSlots(settings.slots, full),
    rules: {
      minOrder: settings.orderRules.minOrder,
      codEnabled: settings.orderRules.codEnabled,
    },
    areas: Object.fromEntries(areas),
  });
});

/** Whether a spot on the map is served, shown while adding an address. */
router.get('/zones/check', async (req, res) => {
  const point = readPoint({ lat: Number(req.query.lat), lng: Number(req.query.lng) });
  const zones = await activeZones();
  const { zone } = placeIn(zones, point);
  res.json({ inUse: zones.length > 0, zone: zone?.name ?? null });
});

router.post('/quote', async (req, res) => {
  const address = findAddress(req.customer, req.body?.addressId);
  const { items, bill, resolvedOffer, couponError, rules, slots, zone, outside } = await quote(
    req.customer,
    req.body?.items,
    address,
    {
      couponCode: text(req.body?.couponCode),
      removeOffer: req.body?.removeOffer === true,
      useWallet: Boolean(req.body?.useWallet),
      paymentMethod: text(req.body?.payment) || 'cod',
      strictCoupon: req.body?.strictCoupon === true,
      shopId: text(req.body?.shopId),
    },
  );
  const full = await fullDays(slots);
  res.json({
    items: items.map(({ serviceId, name, category, unit, qty, price, amount, isOfferEligible }) => ({
      id: serviceId,
      name,
      category,
      unit,
      qty,
      price,
      amount,
      isOfferEligible,
    })),
    bill: { ...bill, gst: { ...bill.gst, seller: undefined } },
    offer: resolvedOffer
      ? {
          id: String(resolvedOffer.offerId),
          code: bill.offerCode,
          name: bill.offerName,
          offerType: bill.offerType,
          discount: bill.discount,
          eligibleAmount: bill.eligibleAmount,
          autoApplied: bill.autoApplied,
        }
      : null,
    couponError: couponError || '',
    area: { zone: zone?.name ?? null, outside, minOrder: rules.minOrder, slots: openSlots(slots, full) },
  });
});

const canCancel = (order) => !order.cancelled && order.stage < STAGE.PICKED_UP;

function view(order, slots) {
  const delivered = order.stage === STAGE.DELIVERED;
  // The latest time each stage was reached.
  const times = {};
  for (const { stage, at } of order.stageTimes) times[stage] = at;

  return {
    code: order.code,
    status: order.cancelled ? 'cancelled' : delivered ? 'delivered' : 'active',
    stage: order.stage,
    times,
    shopStatus: shopStatus(order),
    shopReceivedAt: order.shopReceivedAt ?? null,
    // Not shown when the shop took over the delivery itself.
    shopHandedAt: order.shopDelivers ? null : (order.shopHandedAt ?? null),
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
    shop: order.shop?.id ? { id: String(order.shop.id), name: order.shop.name } : null,
    cancelReason: order.cancelReason || null,
    outsideZone: order.outsideZone,
    driverName: order.driverName,
    // Only the code for the next hand-over is shown.
    otp:
      order.cancelled || delivered
        ? null
        : order.stage < STAGE.PICKED_UP
          ? { type: 'pickup', code: order.pickupOtp }
          : { type: 'delivery', code: order.deliveryOtp },
    hasInvoice: Boolean(order.invoice?.number),
    canCancel: canCancel(order),
    canRequestRefund:
      !order.cancelled && !canCancel(order) && !order.refundRequest && order.refunded < order.total,
  };
}

/** A customer can only ever reach their own orders. */
async function findOrder(req) {
  const order = await Order.findOne({ code: text(req.params.code), customer: req.customer._id });
  if (!order) throw new HttpError(404, 'Order not found');
  return order;
}

async function respond(res, order, status = 200) {
  const { slots } = await getSettings();
  res.status(status).json({ order: view(order, slots) });
}

router.get('/orders', async (req, res) => {
  const [orders, { slots }] = await Promise.all([
    Order.find({ customer: req.customer._id }).sort({ placedAt: -1 }).limit(LIST_LIMIT),
    getSettings(),
  ]);
  res.json({ orders: orders.map((order) => view(order, slots)) });
});

router.post('/orders', async (req, res) => {
  await respond(res, await placeOrder(req.customer, req.body), 201);
});

router.get('/orders/:code', async (req, res) => {
  await respond(res, await findOrder(req));
});

/** The trip a driver is on for this order today, if any. */
const liveTrip = (order) =>
  order.cancelled
    ? null
    : Job.findOne({ orderId: order.code, status: 'assigned', day: { $lte: dayKey() } });

/** Where the driver is, while they are on the way to this customer. */
router.get('/orders/:code/tracking', async (req, res) => {
  const order = await findOrder(req);
  const job = await liveTrip(order);
  if (!job) return res.json({ trip: null });

  const driver = await Driver.findById(job.driver).select('name phone location');
  const live = isFresh(driver?.location);
  const point = (place) => (hasPoint(place) ? { lat: place.lat, lng: place.lng } : null);
  const { status, label } = tripView(job);
  return res.json({
    trip: {
      type: job.type,
      status,
      label,
      driver: {
        name: driver?.name ?? order.driverName,
        phone: driver?.phone,
        location: live ? point(driver.location) : null,
      },
      destination: point(order.location),
      sharing: isFresh(order.liveLocation),
    },
  });
});

/** The customer shares their live position with the driver on the way. */
router.post('/orders/:code/location', async (req, res) => {
  const order = await findOrder(req);
  if (!(await liveTrip(order))) throw new HttpError(409, 'No driver is on the way right now');
  const location = { ...readPoint(req.body), at: new Date() };
  await Order.updateOne({ _id: order._id }, { liveLocation: location });
  res.status(204).end();
});

router.delete('/orders/:code/location', async (req, res) => {
  const order = await findOrder(req);
  await Order.updateOne({ _id: order._id }, { $unset: { liveLocation: 1 } });
  res.status(204).end();
});

router.get('/orders/:code/invoice', async (req, res) => {
  const order = await findOrder(req);
  if (!order.invoice?.number) throw new HttpError(404, 'The invoice is ready after delivery');
  res.json({ invoice: invoiceView(order) });
});

router.post('/orders/:code/cancel', async (req, res) => {
  const order = await findOrder(req);
  if (!canCancel(order)) {
    throw new HttpError(409, 'The clothes are already picked up. Ask for a refund instead.');
  }
  await cancelOrder(order);
  await respond(res, await findOrder(req));
});

router.post('/orders/:code/refund-request', async (req, res) => {
  const order = await findOrder(req);
  const reason = text(req.body?.reason);
  if (!reason || reason.length > 300) throw new HttpError(400, 'Tell us what went wrong');
  if (order.cancelled || canCancel(order) || order.refunded >= order.total) {
    throw new HttpError(409, 'A refund cannot be requested for this order');
  }
  if (order.refundRequest) throw new HttpError(409, 'A refund request is already open');
  order.refundRequest = { reason, requestedAt: new Date() };
  await order.save();
  await respond(res, order);
});

module.exports = router;
