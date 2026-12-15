/**
 * How a booking's clothes travel: the customer's choice of pickup method
 * (self drop-off or seller pickup) and return method (self collection or seller
 * delivery), each chosen on its own.
 *
 * This is the one place that decides:
 *   - which methods a shop offers a customer (admin switch, then the seller's, then validity)
 *   - what each leg costs (never what the app sends)
 *   - which times can be chosen for each leg
 *   - the detailed status of a booking, worked out from its stage and methods
 *
 * Orders from before customers could choose have no methods saved and are read
 * as seller pickup + seller delivery, which is what they were.
 */
import { STAGE, STAGES } from '../models/Order.js';
import { zoneAt } from './zones.js';
import { hasPoint, straightLineKm, ROAD_FACTOR } from './distance.js';
import { tieredFee } from './billing.js';
import { dayKey, atTime, addDays } from '../utils/time.js';
import { HttpError, text } from '../utils/http.js';

const PICKUP = { SELF: 'SELF_DROP_OFF', SELLER: 'SELLER_PICKUP' };
const RETURN = { SELF: 'SELF_COLLECTION', SELLER: 'SELLER_DELIVERY' };
const LABELS = {
  SELF_DROP_OFF: 'Customer self drop-off',
  SELLER_PICKUP: 'Seller pickup',
  SELF_COLLECTION: 'Customer self collection',
  SELLER_DELIVERY: 'Seller delivery',
};
// Leg names: "pickup" and "return" for the customer's choices; trips and
// assignment call the return trip "delivery".
const LEGS = ['pickup', 'return'];
const MAX_FORWARD_DAYS = 7;

/** The two methods of an order. `legacy` is true for orders from before the choice. */
function methodsOf(order) {
  return {
    pickup: order?.pickupMethod ?? PICKUP.SELLER,
    ret: order?.returnMethod ?? RETURN.SELLER,
    legacy: !order?.pickupMethod,
  };
}

const isSelfDropOff = (order) => methodsOf(order).pickup === PICKUP.SELF;
const isSelfCollection = (order) => methodsOf(order).ret === RETURN.SELF;

// ---------------------------------------------------------------- what a shop offers

const hasShopAddress = (shop) => text(shop?.address).length >= 5 && hasPoint(shop?.location);

/** A shop as `rulesFor`'s flat `{address, lat, lng}` vendor, or null without a pin. */
const vendorOf = (shop) =>
  hasPoint(shop?.location) ? { address: shop.address, lat: shop.location.lat, lng: shop.location.lng } : null;

/** The zone the shop is pinned in, or null. */
const shopZone = (zones, shop) => zoneAt(zones, shop?.location);

/**
 * Each method with whether this shop offers it right now, and why not. The admin
 * decides first, then the seller, then whether the shop's details allow it.
 */
function optionsFor(settings, shop, zones) {
  const rules = settings.logistics;
  // A general booking (no partner shop) has nowhere to drop off: driver both ways.
  if (!shop) {
    const off = { enabled: false, reason: 'Only partner shops offer this' };
    return {
      SELF_DROP_OFF: off,
      SELLER_PICKUP: { enabled: true, reason: null },
      SELF_COLLECTION: off,
      SELLER_DELIVERY: { enabled: true, reason: null },
    };
  }
  const own = shop.logistics ?? {};
  const addressOk = hasShopAddress(shop);
  const zoneOk = Boolean(shopZone(zones, shop));
  const option = (adminOn, sellerOn, valid, invalid) => {
    if (!adminOn) return { enabled: false, reason: 'Not offered on the platform right now' };
    if (sellerOn === false) return { enabled: false, reason: `${shop.name || 'This shop'} does not offer this` };
    if (!valid) return { enabled: false, reason: invalid };
    return { enabled: true, reason: null };
  };
  const noAddress = 'The shop has not set its address and map pin yet';
  const noZone = 'The shop is outside our service zones';
  return {
    SELF_DROP_OFF: option(rules.selfDropOffEnabled, own.selfDropOff, addressOk, noAddress),
    SELLER_PICKUP: option(rules.sellerPickupEnabled, own.sellerPickup, zoneOk, noZone),
    SELF_COLLECTION: option(rules.selfCollectionEnabled, own.selfCollection, addressOk, noAddress),
    SELLER_DELIVERY: option(rules.sellerDeliveryEnabled, own.sellerDelivery, zoneOk, noZone),
  };
}

/** Whether a customer can book this shop at all: one way in and one way back. */
function bookable(options) {
  return (
    (options.SELF_DROP_OFF.enabled || options.SELLER_PICKUP.enabled) &&
    (options.SELF_COLLECTION.enabled || options.SELLER_DELIVERY.enabled)
  );
}

/** The zones a shop drives to for one leg: its own, plus any extra the admin allows. */
function servedZones(settings, shop, zones, leg) {
  const own = shopZone(zones, shop);
  const ids = new Set(own ? [String(own._id)] : []);
  if (settings.logistics.sellerZoneOverride) {
    const extra = leg === 'pickup' ? shop.logistics?.pickupZones : shop.logistics?.deliveryZones;
    for (const id of extra ?? []) ids.add(String(id));
  }
  return ids;
}

/** Throws unless the shop sends a driver to `zone` for this leg. */
function assertServesLeg(settings, shop, zones, zone, leg) {
  if (!shop) return;
  if (!zone || !servedZones(settings, shop, zones, leg).has(String(zone._id))) {
    throw new HttpError(
      409,
      leg === 'pickup'
        ? `${shop.name} does not pick up from this address. Choose another address, or drop the clothes off yourself.`
        : `${shop.name} does not deliver to this address. Choose another address, or collect from the shop.`,
    );
  }
}

/** Whether the shop would serve a customer whose address is in `zone`, for listing shops. */
function servesCustomerZone(settings, shop, zones, zone) {
  if (!zone) return false;
  const id = String(zone._id);
  return (
    String(shopZone(zones, shop)?._id) === id ||
    servedZones(settings, shop, zones, 'pickup').has(id) ||
    servedZones(settings, shop, zones, 'return').has(id)
  );
}

// ---------------------------------------------------------------- fees

/** The straight-line distance between a trip's two points, stretched for roads. */
function legDistanceKm(origin, place) {
  if (!hasPoint(origin) || !hasPoint(place?.location)) return 0;
  return straightLineKm(origin, place.location) * ROAD_FACTOR;
}

/**
 * What each leg costs before GST and offers. Self-service legs are free. A
 * driver leg is priced by the admin's base fee + included distance + extra
 * per km (services/billing.js tieredFee), only once the admin has switched
 * that leg's customer charges on; until then it stays at ₹0, as it always has.
 */
function legFees(settings, _shop, methods, { pickupBilling, returnBilling, pickupPlace, returnPlace } = {}) {
  const rules = settings.logistics;
  const { customerFee } = settings.billing;
  const priced = (enabled, method, side, billing, place) => {
    if (!enabled || method !== side.SELLER) return { fee: 0, breakdown: null };
    const breakdown = tieredFee(customerFee[side === PICKUP ? 'pickup' : 'delivery'], legDistanceKm(billing?.shop, place));
    return { fee: breakdown.amount, breakdown };
  };
  const pickup = priced(rules.pickupChargesEnabled, methods.pickup, PICKUP, pickupBilling, pickupPlace);
  const delivery = priced(rules.returnChargesEnabled, methods.ret, RETURN, returnBilling, returnPlace);
  return {
    pickupFee: pickup.fee,
    deliveryFee: delivery.fee,
    pickupBreakdown: pickup.breakdown,
    deliveryBreakdown: delivery.breakdown,
  };
}

/** The billing rules with the platform fee retired, ready for computeBill. */
function billingWithFees(billing, _fees, _methods) {
  return {
    ...billing,
    platformFee: 0,
    freeDeliveryAbove: 0,
  };
}

// ---------------------------------------------------------------- times

const weekday = (day) => new Date(`${day}T12:00:00Z`).getUTCDay();

/**
 * Whether the shop is open during this slot on this day. A shop that set no
 * hours is open whenever the platform runs a slot; a day it did not list is closed.
 */
function shopOpen(shop, day, slot) {
  const hours = shop?.logistics?.hours ?? [];
  if (!hours.length) return true;
  const today = hours.find((h) => h.day === weekday(day));
  if (!today || today.closed) return false;
  return slot.start < today.close && slot.end > today.open;
}

/** The hours as the apps show them, Sunday first. Null when the shop set none. */
function hoursView(shop) {
  const hours = shop?.logistics?.hours ?? [];
  if (!hours.length) return null;
  return [0, 1, 2, 3, 4, 5, 6].map((day) => {
    const h = hours.find((x) => x.day === day);
    return { day, closed: !h || h.closed, open: h?.open ?? null, close: h?.close ?? null };
  });
}

/**
 * The slots offered for one leg, before day and lead-time checks. A driver leg
 * uses the zone's pickup times; a self-service leg uses the shop's chosen times.
 */
function legSlots(kind, { settings, shop, zoneSlots }) {
  if (kind === PICKUP.SELLER || kind === RETURN.SELLER) return zoneSlots.filter((s) => s.open);
  const chosen = kind === PICKUP.SELF ? shop?.logistics?.dropOffSlots : shop?.logistics?.collectionSlots;
  return settings.slots.filter((s) => (chosen?.length ? chosen.includes(s.id) : s.open));
}

/** How long before a slot starts it can still be booked. */
function leadMinutes(settings, shop) {
  return Math.max(settings.logistics.minLeadMinutes ?? 0, shop?.logistics?.pickupPrepMinutes ?? 0);
}

/** Why this slot cannot be chosen for this leg on this day, or null. */
function whySlotClosed(kind, slot, day, { settings, shop, now = new Date() }) {
  const self = kind === PICKUP.SELF || kind === RETURN.SELF;
  if (self && !shopOpen(shop, day, slot)) return 'The shop is closed then';
  const lead = kind === RETURN.SELF || kind === RETURN.SELLER ? 0 : leadMinutes(settings, shop);
  if (atTime(day, slot.start).getTime() < now.getTime() + lead * 60_000) {
    return lead ? `Book at least ${lead} minutes ahead` : 'That time has passed';
  }
  return null;
}

/** The days a first leg can be booked on: today and the next few. */
const bookingDays = (settings, today = dayKey()) =>
  Array.from({ length: settings.logistics.bookingDaysAhead ?? 4 }, (_, i) => addDays(today, i));

/**
 * The first open day on or after `day` for a self collection, so a shop closed
 * on the due day is not offered.
 */
function nextOpenDay(shop, day, slots) {
  for (let i = 0; i <= MAX_FORWARD_DAYS; i += 1) {
    const candidate = addDays(day, i);
    if (slots.some((s) => shopOpen(shop, candidate, s))) return candidate;
  }
  return day;
}

/** One slot as the apps show it. */
const slotView = ({ id, label, start, end }) => ({ id, label, start, end });

/** The slot list for one leg, each day marked with the reason it cannot be chosen. */
function slotTable(kind, days, context) {
  const slots = legSlots(kind, context);
  return slots.map((slot) => ({
    ...slotView(slot),
    closedDays: Object.fromEntries(
      days.map((day) => [day, whySlotClosed(kind, slot, day, context)]).filter(([, why]) => why),
    ),
  }));
}

// ---------------------------------------------------------------- where

/** The customer's place for one trip: the leg's own address, or the order's. */
function legPlace(order, trip) {
  const details = trip === 'pickup' ? order.pickupDetails : order.returnDetails;
  if (details?.address) {
    return { address: details.address, area: details.area, location: details.location };
  }
  return { address: order.address, area: order.area, location: order.location };
}

// ---------------------------------------------------------------- status

/** Whether the shop has acted on the booking, after which changes need its approval. */
function sellerEngaged(order) {
  return Boolean(
    order.sellerAcceptedAt ||
    order.stage > STAGE.BOOKED ||
    order.shopReceivedAt ||
    (order.assignment?.state && order.assignment.state !== 'AWAITING_ESTIMATE'),
  );
}

const assignedStates = ['PERSONAL_ASSIGNED', 'DRIVER_ASSIGNED'];

/** Where one leg has got to, for the seller and admin. */
function legStatus(order, leg) {
  if (order.cancelled) return 'CANCELLED';
  const { pickup, ret } = methodsOf(order);
  if (leg === 'pickup') {
    if (order.stage >= STAGE.PROCESSING || order.shopReceivedAt) return 'RECEIVED';
    if (pickup === PICKUP.SELF) return order.pickupDetails?.missedAt ? 'NOT_DROPPED_OFF' : 'AWAITING_DROP_OFF';
    if (order.stage === STAGE.PICKED_UP) return 'PICKED_UP';
    if (order.stage === STAGE.PICKUP_ASSIGNED || assignedStates.includes(order.assignment?.state)) return 'DRIVER_ASSIGNED';
    return 'AWAITING_DRIVER';
  }
  if (order.stage < STAGE.READY) return 'PENDING';
  if (order.stage === STAGE.READY && order.returnDetails?.choicePending) return 'AWAITING_CHOICE';
  if (ret === RETURN.SELF) {
    if (order.stage === STAGE.DELIVERED) return 'COLLECTED';
    return order.returnDetails?.missedAt ? 'UNCOLLECTED' : 'READY_FOR_COLLECTION';
  }
  if (order.stage === STAGE.DELIVERED) return 'DELIVERED';
  if (order.stage === STAGE.OUT_FOR_DELIVERY) return 'OUT_FOR_DELIVERY';
  if (assignedStates.includes(order.returnAssignment?.state)) return 'DRIVER_ASSIGNED';
  return 'AWAITING_DRIVER';
}

const STATUS = {
  CANCELLED: 'Cancelled',
  BOOKING_CONFIRMED: 'Booking confirmed',
  AWAITING_DROP_OFF: 'Awaiting customer drop-off',
  PICKUP_DRIVER_PENDING: 'Pickup driver assignment pending',
  PICKUP_DRIVER_ASSIGNED: 'Pickup driver assigned',
  PICKUP_IN_PROGRESS: 'Pickup in progress',
  RECEIVED_AT_STORE: 'Clothes received at store',
  PROCESSING: 'Laundry processing',
  QUALITY_CHECK: 'Quality check',
  RETURN_CHOICE_PENDING: 'Ready — choose delivery or collection',
  READY_FOR_COLLECTION: 'Ready for collection',
  READY_FOR_DELIVERY: 'Ready for delivery',
  RETURN_DRIVER_PENDING: 'Return driver assignment pending',
  RETURN_DRIVER_ASSIGNED: 'Return driver assigned',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  COLLECTED: 'Collected by customer',
  COMPLETED: 'Completed',
};

// A booking where the customer both drops the clothes off and collects them
// has no trips, so it shows just these six steps in plainer words.
const SELF_SERVICE_STATUS = {
  BOOKING_CONFIRMED: 'Booking confirmed',
  AWAITING_DROP_OFF: 'Waiting for drop-off of clothes',
  RECEIVED_AT_STORE: 'Clothes received',
  PROCESSING: 'In process',
  QUALITY_CHECK: 'In process',
  RETURN_CHOICE_PENDING: 'Ready — choose delivery or collection',
  READY_FOR_COLLECTION: 'Waiting for clothes to be collected',
  COLLECTED: 'Completed',
  COMPLETED: 'Completed',
};

const isSelfService = ({ pickup, ret }) => pickup === PICKUP.SELF && ret === RETURN.SELF;

const pendingStates = ['AWAITING_ESTIMATE', 'PERSONAL_WINDOW', 'PERSONAL_ASSIGNMENT_EXPIRED', 'BROADCASTING', 'BROADCAST_FAILED'];

/**
 * The booking's detailed status. Statuses that do not apply to the chosen
 * methods never appear: a self drop-off is never "pickup driver pending".
 * Orders from before the choice keep the words they always had.
 */
function statusOf(order) {
  if (order.cancelled) return { key: 'CANCELLED', label: STATUS.CANCELLED };
  const { pickup, ret, legacy } = methodsOf(order);
  const key = (() => {
    switch (order.stage) {
      case STAGE.BOOKED:
        if (pickup === PICKUP.SELF) return 'AWAITING_DROP_OFF';
        if (pendingStates.includes(order.assignment?.state)) return 'PICKUP_DRIVER_PENDING';
        if (assignedStates.includes(order.assignment?.state)) return 'PICKUP_DRIVER_ASSIGNED';
        return 'BOOKING_CONFIRMED';
      case STAGE.PICKUP_ASSIGNED:
        return 'PICKUP_DRIVER_ASSIGNED';
      case STAGE.PICKED_UP:
        return order.shopReceivedAt ? 'RECEIVED_AT_STORE' : 'PICKUP_IN_PROGRESS';
      case STAGE.PROCESSING:
        return order.qualityCheckedAt ? 'QUALITY_CHECK' : 'PROCESSING';
      case STAGE.READY:
        if (order.returnDetails?.choicePending) return 'RETURN_CHOICE_PENDING';
        if (ret === RETURN.SELF) return 'READY_FOR_COLLECTION';
        if (order.shopDelivers || !order.returnAssignment?.state) return 'READY_FOR_DELIVERY';
        return assignedStates.includes(order.returnAssignment.state) ? 'RETURN_DRIVER_ASSIGNED' : 'RETURN_DRIVER_PENDING';
      case STAGE.OUT_FOR_DELIVERY:
        return 'OUT_FOR_DELIVERY';
      default:
        if (order.returnDetails?.customerConfirmedAt) return 'COMPLETED';
        return ret === RETURN.SELF ? 'COLLECTED' : 'DELIVERED';
    }
  })();
  if (legacy) return { key, label: STAGES[order.stage] };
  if (isSelfService({ pickup, ret })) return { key, label: SELF_SERVICE_STATUS[key] ?? STATUS[key] };
  return { key, label: STATUS[key] };
}

/**
 * The steps this booking goes through, given its methods, with whether and when
 * each was reached. Steps that do not apply are left out.
 */
function timeline(order) {
  const { pickup, ret } = methodsOf(order);
  const at = {};
  for (const { stage, at: when } of order.stageTimes ?? []) at[stage] = when;
  const reached = (stage) => order.stage >= stage;
  const received = order.shopReceivedAt ?? (reached(STAGE.PROCESSING) ? at[STAGE.PROCESSING] : null);

  if (isSelfService({ pickup, ret })) {
    const collected = reached(STAGE.DELIVERED) ? (at[STAGE.DELIVERED] ?? order.deliveredAt) : null;
    return [
      { key: 'BOOKING_CONFIRMED', done: true, at: order.placedAt },
      { key: 'AWAITING_DROP_OFF', done: true, at: order.placedAt },
      { key: 'RECEIVED_AT_STORE', done: Boolean(received), at: received },
      { key: 'PROCESSING', done: reached(STAGE.PROCESSING), at: at[STAGE.PROCESSING] },
      { key: 'READY_FOR_COLLECTION', done: reached(STAGE.READY), at: at[STAGE.READY] },
      { key: 'COMPLETED', done: reached(STAGE.DELIVERED), at: collected },
    ].map((s) => ({ ...s, label: SELF_SERVICE_STATUS[s.key], at: s.done ? (s.at ?? null) : null }));
  }

  const steps = [{ key: 'BOOKING_CONFIRMED', done: true, at: order.placedAt }];
  if (pickup === PICKUP.SELF) {
    steps.push({ key: 'AWAITING_DROP_OFF', done: true, at: order.placedAt });
  } else {
    steps.push({ key: 'PICKUP_DRIVER_ASSIGNED', done: reached(STAGE.PICKUP_ASSIGNED), at: at[STAGE.PICKUP_ASSIGNED] });
    steps.push({ key: 'PICKUP_IN_PROGRESS', done: reached(STAGE.PICKED_UP), at: at[STAGE.PICKED_UP] });
  }
  steps.push({ key: 'RECEIVED_AT_STORE', done: Boolean(received), at: received });
  steps.push({ key: 'PROCESSING', done: reached(STAGE.PROCESSING), at: at[STAGE.PROCESSING] });
  if (order.qualityCheckedAt) steps.push({ key: 'QUALITY_CHECK', done: true, at: order.qualityCheckedAt });
  if (ret === RETURN.SELF) {
    steps.push({ key: 'READY_FOR_COLLECTION', done: reached(STAGE.READY), at: at[STAGE.READY] });
    steps.push({ key: 'COLLECTED', done: reached(STAGE.DELIVERED), at: at[STAGE.DELIVERED] });
  } else {
    steps.push({ key: 'READY_FOR_DELIVERY', done: reached(STAGE.READY), at: at[STAGE.READY] });
    steps.push({ key: 'OUT_FOR_DELIVERY', done: reached(STAGE.OUT_FOR_DELIVERY), at: at[STAGE.OUT_FOR_DELIVERY] });
    steps.push({ key: 'DELIVERED', done: reached(STAGE.DELIVERED), at: at[STAGE.DELIVERED] });
  }
  const confirmed = order.returnDetails?.customerConfirmedAt;
  steps.push({ key: 'COMPLETED', done: Boolean(confirmed), at: confirmed ?? null });
  return steps.map((s) => ({ ...s, label: STATUS[s.key], at: s.done ? (s.at ?? null) : null }));
}

// ---------------------------------------------------------------- money at hand-over

/** Cash to collect at the last hand-over: cash on delivery plus any balance a change left. */
function cashDue(order) {
  const cod = order.payment?.method === 'cod' && !order.payment?.paid ? (order.finalPayable ?? order.total) : 0;
  return Math.max(0, Math.round(cod + (order.balanceDue ?? 0)));
}

/** One leg as the apps show it. */
function legView(order, leg) {
  const details = leg === 'pickup' ? order.pickupDetails : order.returnDetails;
  const { pickup, ret } = methodsOf(order);
  const method = leg === 'pickup' ? pickup : ret;
  const self = method === PICKUP.SELF || method === RETURN.SELF;
  const place = legPlace(order, leg === 'pickup' ? 'pickup' : 'delivery');
  return {
    method,
    label: LABELS[method],
    status: legStatus(order, leg),
    self,
    address: self ? null : place.address,
    area: self ? null : place.area,
    shopAddress: self ? (details?.shopAddress ?? order.shop?.address ?? null) : null,
    shopLocation: self && order.shop ? { lat: order.shop.lat, lng: order.shop.lng } : null,
    day: details?.day ?? (leg === 'pickup' ? order.pickupDay : order.deliveryDay) ?? null,
    slotLabel: details?.slotLabel ?? null,
    scheduledAt: details?.scheduledAt ?? null,
    fee: details?.fee ?? (leg === 'pickup' ? order.pickupFee : order.deliveryFee) ?? 0,
    handoverAt: details?.handoverAt ?? null,
    handoverBy: details?.handoverBy ?? null,
    countedPieces: details?.countedPieces ?? null,
    customerConfirmedAt: details?.customerConfirmedAt ?? null,
    missedAt: details?.missedAt ?? null,
  };
}

export { PICKUP, RETURN, LABELS, LEGS, STATUS, methodsOf, isSelfDropOff, isSelfCollection, hasShopAddress, vendorOf, shopZone, optionsFor, bookable, servedZones, assertServesLeg, servesCustomerZone, legFees, billingWithFees, weekday, shopOpen, hoursView, legSlots, leadMinutes, whySlotClosed, bookingDays, nextOpenDay, slotView, slotTable, legPlace, sellerEngaged, legStatus, statusOf, timeline, cashDue, legView };
