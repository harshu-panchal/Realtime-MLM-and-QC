/**
 * Google geocoding and routes, with the same key and the same requests the web's Google
 * Maps JS library makes (Geocoder in laundry-app/api/geo.js, Route.computeRoutes in Navigate).
 */
import { MAPS_KEY, hasMapsKey } from '../config';

const TIMEOUT_MS = 15_000;
const AREA_MAX_LENGTH = 30;
const LINE_MAX_LENGTH = 200;

async function call(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data?.error?.message || 'Request failed');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

const PLUS_CODE = /^[A-Z0-9]{4,8}\+[A-Z0-9]{2,3}\b/;
const AREA_TYPES = ['sublocality_level_1', 'sublocality', 'neighborhood', 'locality'];
const CITY_TYPES = ['locality', 'administrative_area_level_2'];

/** Turns geocoder results into "line", "area", "city" and "pincode" (web: toAddressFields). */
function toAddressFields(results) {
  const result = results.find((r) => !r.types.includes('plus_code')) ?? results[0];
  if (!result) return null;
  const findComponent = (types) =>
    types.map((type) => result.address_components.find((c) => c.types.includes(type))).find(Boolean)?.long_name;
  const area = findComponent(AREA_TYPES);
  const city = findComponent(CITY_TYPES);
  const pincode = findComponent(['postal_code']);
  const line = result.formatted_address
    .split(', ')
    .filter((part) => part !== 'India' && !PLUS_CODE.test(part))
    .join(', ');
  return { line, area: area ?? '', city: city ?? '', pincode: pincode ?? '' };
}

/** Address fields for a position; the coordinates stand in if no address is found (web: describePosition). */
export async function describePosition(location) {
  let fields = null;
  if (hasMapsKey) {
    try {
      const data = await call(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${location.lat},${location.lng}&key=${encodeURIComponent(MAPS_KEY)}`,
      );
      if (data.status === 'OK' && data.results?.length) fields = toAddressFields(data.results);
    } catch {
      // The position itself is what the driver needs.
    }
  }
  const line = fields?.line || `Near ${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`;
  return {
    line: line.slice(0, LINE_MAX_LENGTH),
    area: (fields?.area || 'Current location').slice(0, AREA_MAX_LENGTH),
    city: (fields?.city || '').slice(0, 60),
    pincode: (fields?.pincode || '').slice(0, 10),
  };
}

/** Where a written address is, or null (what the web's Maps Embed "place" search pins). */
export async function findAddress(address) {
  if (!hasMapsKey || !address) return null;
  const data = await call(
    `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(address)}&region=in&key=${encodeURIComponent(MAPS_KEY)}`,
  );
  const location = data.status === 'OK' ? data.results?.[0]?.geometry?.location : null;
  return location ? { lat: location.lat, lng: location.lng } : null;
}

/** Google's encoded polyline as points. */
function decodePolyline(encoded) {
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    for (const axis of ['lat', 'lng']) {
      let result = 0;
      let shift = 0;
      let byte;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 'lat') lat += delta;
      else lng += delta;
    }
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

const toWaypoint = (place) =>
  typeof place === 'string'
    ? { address: place }
    : { location: { latLng: { latitude: place.lat, longitude: place.lng } } };

const toPoint = (latLng) => (latLng ? { lat: latLng.latitude, lng: latLng.longitude } : null);

/**
 * A driving route (web: Route.computeRoutes with fields path, distanceMeters, durationMillis, legs).
 * `destination` is a point or, without a pin, the written address. Returns
 * `{ path, distanceMeters, durationMillis, steps: [{ instructions, endLocation }] }`.
 */
export async function computeRoute(origin, destination) {
  if (!hasMapsKey) throw new Error('No maps key');
  const data = await call('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': MAPS_KEY,
      'X-Goog-FieldMask':
        'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.legs.steps.navigationInstruction,routes.legs.steps.endLocation',
    },
    body: JSON.stringify({
      origin: toWaypoint(origin),
      destination: toWaypoint(destination),
      travelMode: 'DRIVE',
      languageCode: 'en',
      units: 'METRIC',
    }),
  });
  const route = data.routes?.[0];
  if (!route) throw new Error('No route found');
  return {
    path: route.polyline?.encodedPolyline ? decodePolyline(route.polyline.encodedPolyline) : [],
    distanceMeters: route.distanceMeters ?? 0,
    durationMillis: (parseFloat(route.duration) || 0) * 1000,
    steps: (route.legs?.[0]?.steps ?? []).map((step) => ({
      instructions: step.navigationInstruction?.instructions ?? '',
      endLocation: toPoint(step.endLocation?.latLng),
    })),
  };
}
