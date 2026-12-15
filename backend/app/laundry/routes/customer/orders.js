import express from 'express';
import { Order, STAGE, shopStatus } from '../../models/Order.js';
import { Service, SERVICE_CATEGORIES } from '../../models/Catalog.js';
import { Job } from '../../models/Job.js';
import { Driver } from '../../models/Driver.js';
import { getSettings } from '../../models/Settings.js';
import { quote, placeOrders, findAddress } from '../../services/checkout.js';
import { activeZones, placeIn, rulesFor } from '../../services/zones.js';
import { fullDays } from '../../services/capacity.js';
import { hasPoint } from '../../services/distance.js';
import { shopServices, summary, shopsIn, openShop } from '../../services/shops.js';
import { isFresh, readPoint } from '../../services/location.js';
import { tripView } from '../../services/trips.js';
import * as logistics from '../../services/logistics.js';
import * as changes from '../../services/logisticsChanges.js';
import { addItemsAtPickup, addOnCatalog, canAddOnPickup } from '../../services/orderAddOns.js';
import { optionsView } from '../../services/checkoutLogistics.js';
import { Shop } from '../../models/Shop.js';
import { inboxRouter } from '../notificationsInbox.js';
import { dayKey } from '../../utils/time.js';
import { cancelOrder } from '../../services/orders.js';
import { billView, invoiceView } from '../../services/invoices.js';
import { HttpError, text } from '../../utils/http.js';

const LIST_LIMIT = 100;

const router = express.Router();

router.use('/notifications', inboxRouter('customer', (req) => req.customer._id));

const openSlots = (slots, full = {}) =>
  slots
    .filter((s) => s.open)
    .map(({ id, label, start }) => ({ id, label, start, fullDays: full[id] ?? [] }));

/** Partner shops in the zone of one of the customer's addresses. */
router.get('/shops', async (req, res) => {
  const address = findAddress(req.customer, req.query.addressId);
  const zones = await activeZones();
  const { zone } = placeIn(zones, address?.location);
  const available = await shopsIn(zones, zone, await getSettings());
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

/**
 * Checkout: how the clothes can reach the shop and come back, with fees and
 * times, for this shop and these addresses. Prices are the server's.
 */
router.get('/logistics/options', async (req, res) => {
  const shop = text(req.query.shopId) ? await openShop(text(req.query.shopId)) : null;
  const [settings, zones] = await Promise.all([getSettings(), activeZones()]);
  res.json(optionsView({ settings, zones, shop, customer: req.customer, query: req.query }));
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
  const { items, bill, multiDay, resolvedOffer, couponError, rules, slots, zone, outside, legs } = await quote(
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
      logistics: {
        pickupMethod: req.body?.pickupMethod,
        returnMethod: req.body?.returnMethod,
        returnAddressId: req.body?.returnAddressId,
        pickupDays: req.body?.pickupDays,
      },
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
    multiDay,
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
    // What the bill's pickup and delivery lines are for.
    logistics: {
      pickupMethod: legs.methods.pickup,
      returnMethod: legs.methods.ret,
      pickupLabel: logistics.LABELS[legs.methods.pickup],
      returnLabel: logistics.LABELS[legs.methods.ret],
      pickupFee: bill.pickupFee,
      deliveryFee: bill.deliveryFee,
    },
  });
});

const canCancel = (order) => !order.cancelled && order.stage < STAGE.PICKED_UP;

/**
 * The code for the next hand-over, and only that one. A drop-off code is shown
 * to the shop; a collection code exists only once the order is ready.
 */
function nextOtp(order) {
  if (order.cancelled || order.stage === STAGE.DELIVERED) return null;
  const { pickup, ret } = logistics.methodsOf(order);
  if (order.stage < STAGE.PICKED_UP) {
    return { type: pickup === logistics.PICKUP.SELF ? 'dropoff' : 'pickup', code: order.pickupOtp };
  }
  if (order.stage === STAGE.READY && order.returnDetails?.choicePending) return null;
  if (ret === logistics.RETURN.SELF) {
    return order.stage === STAGE.READY ? { type: 'collection', code: order.deliveryOtp } : null;
  }
  return { type: 'delivery', code: order.deliveryOtp };
}

function view(order, slots) {
  const delivered = order.stage === STAGE.DELIVERED;
  const { pickup, ret, legacy } = logistics.methodsOf(order);
  const status = logistics.statusOf(order);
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
    addOns: order.addOns ?? [],
    bill: billView(order),
    payment: order.payment.method,
    paid: order.payment.paid,
    refunded: order.refunded,
    refundRequested: Boolean(order.refundRequest),
    placedAt: order.placedAt,
    pickupDay: order.pickupDay ?? null,
    deliveryDay: order.deliveryDay ?? null,
    batchId: order.batchId ?? null,
    batchIndex: order.batchIndex ?? null,
    batchTotal: order.batchTotal ?? null,
    slotLabel: slots.find((s) => s.id === order.pickupSlot)?.label ?? '',
    address: order.address,
    area: order.area,
    zone: order.zone?.name ?? null,
    shop: order.shop?.id ? { id: String(order.shop.id), name: order.shop.name } : null,
    cancelReason: order.cancelReason || null,
    outsideZone: order.outsideZone,
    driverName: order.driverName,
    // Only the code for the next hand-over is shown.
    otp: nextOtp(order),
    statusKey: status.key,
    statusLabel: status.label,
    pickupMethod: pickup,
    returnMethod: ret,
    legacy,
    pickupLeg: logistics.legView(order, 'pickup'),
    returnLeg: logistics.legView(order, 'return'),
    timeline: logistics.timeline(order),
    pendingChange: changes.pendingView(order),
    changeHistory: changes.historyView(order),
    balanceDue: order.balanceDue ?? 0,
    cashDue: order.cancelled || delivered ? 0 : logistics.cashDue(order),
    awaitingReturnChoice: Boolean(!order.cancelled && order.stage === STAGE.READY && order.returnDetails?.choicePending),
    returnChoiceRequestedAt: order.returnDetails?.choiceRequestedAt ?? null,
    canConfirmReceipt: delivered && !order.cancelled && !order.returnDetails?.customerConfirmedAt,
    canChangePickup: !order.cancelled && order.stage <= STAGE.PICKUP_ASSIGNED && !order.shopReceivedAt,
    canChangeReturn:
      !order.cancelled &&
      order.stage < STAGE.OUT_FOR_DELIVERY &&
      !order.shopHandedAt &&
      !delivered &&
      !order.returnDetails?.choicePending,
    sellerAccepted: logistics.sellerEngaged(order),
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
  const created = await placeOrders(req.customer, req.body);
  const { slots } = await getSettings();
  const views = created.map((o) => view(o, slots));
  res.status(201).json({ order: views[0], orders: views });
});

router.get('/orders/:code', async (req, res) => {
  const order = await findOrder(req);
  const { slots } = await getSettings();
  const body = view(order, slots);
  // The booking keeps the shop's address as it was; if the shop has since moved,
  // a customer who is going there sees where it is now.
  const going = !order.cancelled && order.stage < STAGE.DELIVERED && order.shop?.id;
  if (going && (body.pickupLeg.self || body.returnLeg.self || body.awaitingReturnChoice)) {
    const shop = await Shop.findById(order.shop.id).select('address location open status');
    if (shop) {
      body.shopNow = {
        address: shop.address,
        location: hasPoint(shop.location) ? { lat: shop.location.lat, lng: shop.location.lng } : null,
        moved: shop.address !== order.shop.address,
        open: shop.open && shop.status === 'approved',
        hours: logistics.hoursView(shop),
      };
    }
  }
  const pickupJob =
    !order.cancelled && order.stage <= STAGE.PICKUP_ASSIGNED
      ? await Job.findOne({ orderId: order.code, type: 'pickup', status: 'assigned' }).select('type status tripStatus')
      : null;
  body.canAddOnItems = canAddOnPickup(order, pickupJob);
  res.json({ order: body });
});

router.get('/orders/:code/addons/catalog', async (req, res) => {
  const order = await findOrder(req);
  const pickupJob = await Job.findOne({ orderId: order.code, type: 'pickup', status: 'assigned' }).select(
    'type status tripStatus',
  );
  if (!canAddOnPickup(order, pickupJob)) {
    throw new HttpError(409, 'Extra items can be added once the pickup driver has arrived');
  }
  res.json({ items: await addOnCatalog(order) });
});

router.post('/orders/:code/addons', async (req, res) => {
  const order = await findOrder(req);
  const { order: updated, delta } = await addItemsAtPickup(order, req.body?.items, {
    actor: 'customer',
    actorId: req.customer._id,
  });
  const { slots } = await getSettings();
  const body = view(updated, slots);
  body.canAddOnItems = true;
  res.json({ addedDelta: delta, order: body });
});

/** The customer confirms they have their clothes back. Once only. */
router.post('/orders/:code/confirm-receipt', async (req, res) => {
  const order = await findOrder(req);
  if (order.cancelled || order.stage !== STAGE.DELIVERED) {
    throw new HttpError(409, 'You can confirm once your clothes are back with you');
  }
  await Order.updateOne(
    { _id: order._id, 'returnDetails.customerConfirmedAt': null },
    { 'returnDetails.customerConfirmedAt': new Date() },
  );
  await respond(res, await findOrder(req));
});

// ---------------------------------------------------------------- pickup and return changes

router.get('/orders/:code/return-choice', async (req, res) => {
  const order = await findOrder(req);
  res.json(await changes.returnChoiceView(order, { customer: req.customer, addressId: text(req.query.addressId) }));
});

router.post('/orders/:code/return-choice', async (req, res) => {
  const order = await changes.confirmReturnChoice(await findOrder(req), req.customer, req.body);
  await respond(res, order);
});

router.get('/orders/:code/changes', async (req, res) => {
  const order = await findOrder(req);
  res.json({ pending: changes.pendingView(order), history: changes.historyView(order) });
});

/** What a change would do and cost, before asking for it. */
router.post('/orders/:code/changes/preview', async (req, res) => {
  const order = await findOrder(req);
  res.json({ change: await changes.preview(order, 'customer', req.body, { customer: req.customer }) });
});

/** Applied at once before the shop has started on the booking; otherwise sent to the shop. */
router.post('/orders/:code/changes', async (req, res) => {
  const { applied } = await changes.request(await findOrder(req), 'customer', req.body, { customer: req.customer });
  const { slots } = await getSettings();
  res.status(201).json({ applied, order: view(await findOrder(req), slots) });
});

router.post('/orders/:code/changes/:id/:answer', async (req, res) => {
  const order = await findOrder(req);
  const { id, answer } = req.params;
  if (answer === 'withdraw') await changes.withdraw(order, 'customer', id);
  else if (answer === 'approve' || answer === 'reject') {
    await changes.decide(order, 'customer', id, answer === 'approve', { note: req.body?.note });
  } else throw new HttpError(404, 'Not found');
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
      destination: point(logistics.legPlace(order, job.type).location),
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

export default router;
