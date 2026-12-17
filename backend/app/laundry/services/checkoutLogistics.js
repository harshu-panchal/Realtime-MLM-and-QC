/**
 * The customer's pickup and return choices at checkout, checked and priced on
 * the server. The app only says which method, address and time; it never says
 * what anything costs.
 */
import mongoose from 'mongoose';
import { reachable, rulesFor } from './serviceArea.js';
import { hasPoint } from './distance.js';
import * as L from './logistics.js';
import { atTime, addDays, dayKey } from '../utils/time.js';
import { HttpError, text } from '../utils/http.js';

const DEFAULT_TURNAROUND = 2;
// How far ahead return times are listed for the app.
const RETURN_DAYS = 21;

const findAddress = (customer, id) =>
  mongoose.isValidObjectId(id) ? (customer?.addresses?.id(id) ?? null) : null;

/**
 * The two methods from a request. An app that sends neither gets the original
 * service, a driver both ways, and the order is kept exactly as before (`legacy`):
 * no methods are saved, so delivery is dispatched as it always was.
 */
function readMethods(body) {
  const legacy = !text(body?.pickupMethod) && !text(body?.returnMethod);
  const pickup = text(body?.pickupMethod) || L.PICKUP.SELLER;
  const ret = text(body?.returnMethod) || L.RETURN.SELLER;
  if (!Object.values(L.PICKUP).includes(pickup)) throw new HttpError(400, 'Choose how to send your clothes');
  if (!Object.values(L.RETURN).includes(ret)) throw new HttpError(400, 'Choose how to get your clothes back');
  return { pickup, ret, legacy };
}

function assertOffered(options, methods) {
  for (const method of [methods.pickup, methods.ret]) {
    if (!options[method].enabled) {
      throw new HttpError(409, `${L.LABELS[method]} is not available: ${options[method].reason}.`);
    }
  }
}

const outsideMessage = (address) =>
  hasPoint(address.location)
    ? 'We do not serve this area yet. Choose another address.'
    : 'Add a map pin to this address so we can confirm we serve it.';

/** The shop's own pin if there is one, else the general shop, as the origin for driver legs. */
const originFor = (shop, settings) => (hasPoint(shop?.location) ? shop.location : settings.billing.shop);

/**
 * Addresses for the booking, and whether each is within the service radius.
 * The address of a self-service leg is only the customer's contact, so it is
 * never checked against the radius.
 */
function placeLegs({ customer, body, methods, shop, settings, strict = true }) {
  const address = findAddress(customer, body?.addressId);
  if (!address && strict) throw new HttpError(400, 'Choose an address');
  const origin = originFor(shop, settings);
  const main = address ? reachable(settings, origin, address.location) : { outside: false };

  let returnAddress = null;
  let returnPlace = { outside: false };
  if (methods.ret === L.RETURN.SELLER) {
    returnAddress = findAddress(customer, text(body?.returnAddressId) || body?.addressId);
    if (!returnAddress && strict) throw new HttpError(400, 'Choose the delivery address');
    if (returnAddress) returnPlace = reachable(settings, origin, returnAddress.location);
  }

  if (strict) {
    // A general booking, or a driver going to an address, needs the address within reach.
    const driverToMain = !shop || methods.pickup === L.PICKUP.SELLER;
    if (driverToMain && main.outside) throw new HttpError(409, outsideMessage(address));
    if (returnAddress && returnPlace.outside) throw new HttpError(409, outsideMessage(returnAddress));
    if (shop && methods.pickup === L.PICKUP.SELLER) L.assertServesLeg(settings, shop, address?.location, 'pickup');
    if (shop && returnAddress) L.assertServesLeg(settings, shop, returnAddress.location, 'return');
  }
  return { address, outside: main.outside, returnAddress, returnOutside: returnPlace.outside };
}

/** The general rules for the booking: the shop's own pin for a partner-shop trip. */
function rulesForBooking(settings, shop) {
  return rulesFor(settings, L.vendorOf(shop));
}

/** Fees and billing for the chosen methods. */
function pricing({ settings, shop, methods, address, returnAddress }) {
  const rules = rulesForBooking(settings, shop);
  const returnRules = rules;
  const fees = L.legFees(settings, shop, methods, {
    pickupBilling: rules.billing,
    returnBilling: returnRules.billing,
    pickupPlace: address,
    returnPlace: returnAddress,
  });
  return { rules, returnRules, fees, billing: L.billingWithFees(rules.billing, fees, methods) };
}

const MAX_MULTI_DAYS = 14;

/** Parses single `pickupDay` or multi-select `pickupDays` into unique sorted YYYY-MM-DD strings. */
function normalizePickupDays(body) {
  if (Array.isArray(body?.pickupDays) && body.pickupDays.length > 0) {
    const unique = [...new Set(body.pickupDays.map((d) => text(d)).filter(Boolean))].sort();
    if (!unique.length || unique.length > MAX_MULTI_DAYS) {
      throw new HttpError(400, `Choose between 1 and ${MAX_MULTI_DAYS} pickup days`);
    }
    return unique;
  }
  return [text(body?.pickupDay)];
}

/** The pickup or drop-off time from a request, checked against the leg's own rules. */
function readFirstLeg(body, methods, context, dayOverride = null) {
  const self = methods.pickup === L.PICKUP.SELF;
  const what = self ? 'drop-off' : 'pickup';
  const day = dayOverride ?? text(body?.pickupDay);
  const slot = L.legSlots(methods.pickup, context).find((s) => s.id === text(body?.slot));
  if (!L.bookingDays(context.settings).includes(day) || !slot) throw new HttpError(400, `Choose a ${what} day and time`);
  const why = L.whySlotClosed(methods.pickup, slot, day, context);
  if (why) throw new HttpError(409, `That ${what} time cannot be booked: ${why.toLowerCase()}. Choose another.`);
  return { day, slot };
}

/** The return day and time. Without a chosen time, the pickup's time or the first open one. */
function readReturnLeg(body, methods, firstDay, firstSlot, turnaround, context) {
  const self = methods.ret === L.RETURN.SELF;
  const slots = L.legSlots(methods.ret, context);
  let day = addDays(firstDay, turnaround);
  if (self) day = L.nextOpenDay(context.shop, day, slots);
  const usable = (s) => !self || L.shopOpen(context.shop, day, s);

  const asked = text(body?.returnSlot);
  let slot;
  if (asked) {
    slot = slots.find((s) => s.id === asked);
    if (!slot || !usable(slot)) {
      throw new HttpError(400, self ? 'Choose a collection time when the shop is open' : 'Choose a delivery time');
    }
  } else {
    slot = slots.find((s) => s.id === firstSlot.id && usable(s)) ?? slots.find(usable) ?? null;
  }
  if (!slot) throw new HttpError(409, self ? 'The shop has no collection times open' : 'No delivery times are open in this area');
  return { day, slot };
}

const shopPlace = (shop) => ({
  shopAddress: shop.address,
  shopLocation: { lat: shop.location.lat, lng: shop.location.lng },
});
const addressPlace = (address) => ({ address: address.line, area: address.area, location: address.location });
const timing = (day, slot) => ({
  day,
  slotId: slot.id,
  slotLabel: slot.label,
  scheduledAt: atTime(day, slot.start),
  windowEndAt: atTime(day, slot.end),
});

/**
 * Everything checkout needs about the legs: methods, addresses, times and
 * the billing rules with the right fees. Supports single-day and multi-day bookings.
 */
function resolveForCheckout({ body, customer, settings, shop, turnaround = DEFAULT_TURNAROUND }) {
  const methods = readMethods(body);
  assertOffered(L.optionsFor(settings, shop), methods);
  const places = placeLegs({ customer, body, methods, shop, settings });
  const { rules, returnRules, fees, billing } = pricing({ settings, shop, methods, ...places });

  const requestedDays = normalizePickupDays(body);
  const perDaySchedules = requestedDays.map((dayInput) => {
    const first = readFirstLeg(body, methods, { settings, shop, zoneSlots: rules.slots }, dayInput);
    const back = readReturnLeg(body, methods, first.day, first.slot, turnaround, {
      settings,
      shop,
      zoneSlots: returnRules.slots,
    });
    const pickupDetails = {
      method: methods.pickup,
      ...(methods.pickup === L.PICKUP.SELF ? shopPlace(shop) : addressPlace(places.address)),
      ...timing(first.day, first.slot),
      fee: fees.pickupFee,
      feeBreakdown: fees.pickupBreakdown ?? undefined,
    };
    const returnDetails = {
      method: methods.ret,
      ...(methods.ret === L.RETURN.SELF ? shopPlace(shop) : addressPlace(places.returnAddress)),
      ...timing(back.day, back.slot),
      fee: fees.deliveryFee,
      feeBreakdown: fees.deliveryBreakdown ?? undefined,
      prepMinutes: shop?.logistics?.returnPrepMinutes ?? 0,
    };
    return {
      first,
      schedule: { pickupDay: first.day, pickupSlot: first.slot.id, deliveryDay: back.day, returnSlot: back.slot.id },
      pickupDetails,
      returnDetails,
    };
  });

  const lead = perDaySchedules[0];
  return {
    methods,
    ...places,
    rules,
    billing,
    fees,
    schedule: lead.schedule,
    firstSlot: lead.first.slot,
    // Driver pickups are limited per slot; customers walking in are not.
    needsCapacity: methods.pickup === L.PICKUP.SELLER,
    pickupDetails: lead.pickupDetails,
    returnDetails: lead.returnDetails,
    perDaySchedules,
  };
}

/** The legs for a price quote: no times needed, and the address may be missing. */
function resolveForQuote({ body, customer, settings, shop }) {
  const methods = readMethods(body);
  assertOffered(L.optionsFor(settings, shop), methods);
  const places = placeLegs({ customer, body, methods, shop, settings, strict: Boolean(body?.addressId) });
  return { methods, ...places, ...pricing({ settings, shop, methods, ...places }) };
}

/**
 * What the checkout screen shows: each method with whether it can be chosen,
 * what it costs, and its times by day.
 */
function optionsView({ settings, shop, customer, query }) {
  const options = L.optionsFor(settings, shop);
  const address = findAddress(customer, query?.addressId);
  const returnAddress = findAddress(customer, text(query?.returnAddressId) || query?.addressId);
  const origin = originFor(shop, settings);
  const main = address ? reachable(settings, origin, address.location) : { outside: false };
  const back = returnAddress ? reachable(settings, origin, returnAddress.location) : { outside: false };
  const rules = rulesForBooking(settings, shop);
  const returnRules = rules;
  const fees = L.legFees(
    settings,
    shop,
    { pickup: L.PICKUP.SELLER, ret: L.RETURN.SELLER },
    { pickupBilling: rules.billing, returnBilling: returnRules.billing, pickupPlace: address, returnPlace: returnAddress },
  );

  // A driver leg also needs the address served; say why not, without blocking the other choice.
  const reach = (leg, place, addr) => {
    if (!addr) return 'Choose an address';
    if (place.outside) return outsideMessage(addr);
    if (!shop) return null;
    return L.withinServiceRadius(settings, shop, addr.location)
      ? null
      : `${shop.name} does not ${leg === 'pickup' ? 'pick up from' : 'deliver to'} this address`;
  };
  const pickupReach = reach('pickup', main, address);
  const returnReach = reach('return', back, returnAddress);

  const days = L.bookingDays(settings);
  const today = dayKey();
  const returnDays = Array.from({ length: RETURN_DAYS }, (_, i) => addDays(today, i));
  const table = (kind, list, zoneSlots) => L.slotTable(kind, list, { settings, shop, zoneSlots });
  const method = (kind, extra) => ({
    method: kind,
    label: L.LABELS[kind],
    enabled: options[kind].enabled && !extra.problem,
    reason: options[kind].reason ?? extra.problem ?? null,
    ...extra,
  });

  return {
    days,
    returnDays,
    leadMinutes: L.leadMinutes(settings, shop),
    shop: shop
      ? {
          id: shop.id,
          name: shop.name,
          address: shop.address,
          location: hasPoint(shop.location) ? { lat: shop.location.lat, lng: shop.location.lng } : null,
          hours: L.hoursView(shop),
          collectionInstructions: shop.logistics?.collectionInstructions ?? '',
        }
      : null,
    pickup: [
      method(L.PICKUP.SELF, { fee: 0, slots: table(L.PICKUP.SELF, days, rules.slots) }),
      method(L.PICKUP.SELLER, {
        fee: fees.pickupFee,
        problem: pickupReach,
        slots: table(L.PICKUP.SELLER, days, rules.slots),
      }),
    ],
    return: [
      method(L.RETURN.SELF, { fee: 0, slots: table(L.RETURN.SELF, returnDays, returnRules.slots) }),
      method(L.RETURN.SELLER, {
        fee: fees.deliveryFee,
        problem: returnReach,
        freeDeliveryAbove: 0,
        slots: table(L.RETURN.SELLER, returnDays, returnRules.slots),
      }),
    ],
  };
}

export { readMethods, resolveForCheckout, resolveForQuote, optionsView, findAddress, normalizePickupDays };
