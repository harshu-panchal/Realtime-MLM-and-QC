/** Which zone an address is in, and the rules that apply there. */
import { Zone } from '../models/Zone.js';
import { hasPoint } from './distance.js';

/** Whether the point is inside the outline (ray casting). */
function contains(boundary, { lat, lng }) {
  let inside = false;
  for (let i = 0, j = boundary.length - 1; i < boundary.length; j = i++) {
    const a = boundary[i];
    const b = boundary[j];
    if (a.lat > lat !== b.lat > lat) {
      const crossing = a.lng + ((lat - a.lat) / (b.lat - a.lat)) * (b.lng - a.lng);
      if (lng < crossing) inside = !inside;
    }
  }
  return inside;
}

/** The size of an outline, only used to compare zones with each other. */
function size(boundary) {
  const sum = boundary.reduce((total, a, i) => {
    const b = boundary[(i + 1) % boundary.length];
    return total + a.lng * b.lat - b.lng * a.lat;
  }, 0);
  return Math.abs(sum) / 2;
}

/** Where zones overlap, the smallest one wins. */
function zoneAt(zones, location) {
  if (!hasPoint(location)) return null;
  return (
    zones
      .filter((zone) => contains(zone.boundary, location))
      .sort((a, b) => size(a.boundary) - size(b.boundary))[0] ?? null
  );
}

const activeZones = () => Zone.find({ active: true });

/**
 * The zone for a map position. `outside` is true only while zones are in use and
 * none covers it, including when there is no position.
 */
function placeIn(zones, location) {
  const zone = zoneAt(zones, location);
  return { zone, outside: zones.length > 0 && !zone };
}

/** The general settings with a zone's own values laid over them. */
function rulesFor(settings, zone, vendor) {
  const { billing, orderRules, slots } = settings.toObject();
  const driver = { ...billing.driver };
  for (const key of ['pickupPerKm', 'deliveryPerKm']) driver[key] = zone?.[key] ?? driver[key];
  // A zone's flat per-km figure, where it sets one, only replaces the rate
  // charged beyond the included distance; the base fee and included distance
  // stay the platform's own.
  const driverPayout = {
    pickup: { ...billing.driverPayout.pickup, perKmAfter: zone?.pickupPerKm ?? billing.driverPayout.pickup.perKmAfter },
    delivery: { ...billing.driverPayout.delivery, perKmAfter: zone?.deliveryPerKm ?? billing.driverPayout.delivery.perKmAfter },
  };

  return {
    billing: {
      ...billing,
      platformFee: 0,
      pickupFee: 0,
      deliveryFee: 0,
      freeDeliveryAbove: 0,
      driver,
      driverPayout,
      // Trips for a partner shop's order start at that shop.
      shop: hasPoint(vendor)
        ? { address: vendor.address, lat: vendor.lat, lng: vendor.lng }
        : hasPoint(zone?.shop)
          ? zone.shop.toObject()
          : billing.shop,
    },
    minOrder: zone?.minOrder ?? orderRules.minOrder,
    codEnabled: orderRules.codEnabled,
    // A zone with its own pickup times offers exactly those.
    slots: zone?.slots.length
      ? slots.map((slot) => ({ ...slot, open: zone.slots.includes(slot.id) }))
      : slots,
  };
}

export { contains, zoneAt, activeZones, placeIn, rulesFor };
