/**
 * How far a customer is from the shop, one way. Google's road distance is used
 * when GOOGLE_MAPS_API_KEY is set. If that is missing or fails, the straight
 * line between the two map pins is stretched to allow for roads.
 */
import { HttpError, text } from '../utils/http.js';

const ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const TIMEOUT_MS = 5000;
const ROAD_FACTOR = 1.3;
// Anything further is taken to be a wrong pin or a wrongly matched address.
const MAX_TRIP_KM = 100;
const EARTH_RADIUS_KM = 6371;

const hasPoint = (place) => Number.isFinite(place?.lat) && Number.isFinite(place?.lng);

const hasRoadKey = () => Boolean(process.env.GOOGLE_MAPS_API_KEY);

const oneDecimal = (value) => Math.round(value * 10) / 10;

function straightLineKm(from, to) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const a =
    Math.sin(radians(to.lat - from.lat) / 2) ** 2 +
    Math.cos(radians(from.lat)) *
      Math.cos(radians(to.lat)) *
      Math.sin(radians(to.lng - from.lng) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

const waypoint = ({ lat, lng }) => ({ location: { latLng: { latitude: lat, longitude: lng } } });

/** Road distance in km from Google's Routes API. Throws if it gives no route. */
async function roadKm(from, destination) {
  const res = await fetch(ROUTES_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': process.env.GOOGLE_MAPS_API_KEY,
      'X-Goog-FieldMask': 'routes.distanceMeters',
    },
    body: JSON.stringify({
      origin: waypoint(from),
      destination,
      travelMode: 'DRIVE',
      regionCode: 'in',
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error?.message ?? `HTTP ${res.status}`);
  const route = data.routes?.[0];
  if (!route) throw new Error('No route found');
  // Google leaves the field out when the distance is zero.
  return (route.distanceMeters ?? 0) / 1000;
}

/** Estimated road distance in km between two pinned points, or null if either is unpinned. */
function estimateRoadKm(from, to) {
  if (!hasPoint(from) || !hasPoint(to)) return null;
  return oneDecimal(straightLineKm(from, to) * ROAD_FACTOR);
}

/**
 * Returns { km, source: 'road' | 'estimate' }, or null if the distance cannot be
 * worked out. `customer` has an address, an area and, if pinned, a location.
 */
async function tripDistance(shop, customer) {
  if (!hasPoint(shop)) return null;
  const pinned = hasPoint(customer.location);
  const within = (km, source) => (km <= MAX_TRIP_KM ? { km: oneDecimal(km), source } : null);

  if (hasRoadKey()) {
    // Without a pin, Google looks up the written address.
    const destination = pinned
      ? waypoint(customer.location)
      : { address: `${customer.address}, ${customer.area}` };
    try {
      return within(await roadKm(shop, destination), 'road');
    } catch (err) {
      console.warn('Google road distance failed:', err.message);
    }
  }
  return pinned ? within(straightLineKm(shop, customer.location) * ROAD_FACTOR, 'estimate') : null;
}

/** A shop's map position from a form, or only its address if none was given. */
function readShop(input) {
  const address = text(input?.address);
  if (address.length > 200) throw new HttpError(400, 'The shop address is too long');
  const [lat, lng] = ['lat', 'lng'].map((key) => String(input?.[key] ?? '').trim());
  if (!lat && !lng) return { address };
  const point = { lat: Number(lat), lng: Number(lng) };
  if (!lat || !lng || !(Math.abs(point.lat) <= 90) || !(Math.abs(point.lng) <= 180)) {
    throw new HttpError(400, 'Enter both the shop latitude and longitude correctly');
  }
  return { address, ...point };
}

export { tripDistance, straightLineKm, estimateRoadKm, readShop, hasPoint, hasRoadKey, MAX_TRIP_KM, ROAD_FACTOR };
