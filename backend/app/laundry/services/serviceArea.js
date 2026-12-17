/** Whether a place is near enough a shop (or the general shop) to be served. */
import { estimateRoadKm, hasPoint } from './distance.js';

/** Estimated road distance in km, or null if either point is unpinned. */
const distanceKm = (a, b) => estimateRoadKm(a, b);

/**
 * Whether `location` is within the admin's service radius of `origin` (a
 * shop's own pin, or the general shop for a booking with no partner shop).
 * Unpinned either way counts as outside: there is nothing to measure yet.
 */
function reachable(settings, origin, location) {
  if (!hasPoint(origin) || !hasPoint(location)) return { within: false, outside: true };
  const km = distanceKm(origin, location);
  const within = km != null && km <= settings.discovery.radiusKm;
  return { within, outside: !within };
}

/** The general settings, with `billing.shop` swapped for a partner shop's own pin. */
function rulesFor(settings, vendor) {
  const { billing, orderRules, slots } = settings.toObject();
  return {
    billing: {
      ...billing,
      platformFee: 0,
      pickupFee: 0,
      deliveryFee: 0,
      freeDeliveryAbove: 0,
      shop: hasPoint(vendor) ? { address: vendor.address, lat: vendor.lat, lng: vendor.lng } : billing.shop,
    },
    minOrder: orderRules.minOrder,
    codEnabled: orderRules.codEnabled,
    slots,
  };
}

export { distanceKm, reachable, rulesFor };
