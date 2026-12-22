/**
 * Google geocoding and place search for the shop location picker, with the same key and
 * the same requests the web's Google Maps JS library makes (Geocoder, Places autocomplete).
 */
import { MAPS_KEY } from '../config';

const TIMEOUT_MS = 15_000;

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

/** Turns geocoder results into the "line", "area", "city" and "pincode" fields (web: toAddressFields). */
export function toAddressFields(results) {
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

/** The address of a spot, or null. */
export async function reverseGeocode({ lat, lng }) {
  const data = await call(
    `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(MAPS_KEY)}`,
  );
  if (data.status !== 'OK' || !data.results?.length) return null;
  return toAddressFields(data.results);
}

/** A random id that groups typing and the pick into one Google billing session. */
export function newSessionToken() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Place suggestions in India near `center` (web: AutocompleteSuggestion.fetchAutocompleteSuggestions). */
export async function autocomplete(input, center, sessionToken) {
  const data = await call('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': MAPS_KEY },
    body: JSON.stringify({
      input,
      sessionToken,
      includedRegionCodes: ['in'],
      locationBias: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: 30000 } },
    }),
  });
  return (data.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter(Boolean)
    .map((p) => ({ placeId: p.placeId, text: p.text?.text ?? '' }));
}

/** Where a suggested place is (web: place.fetchFields({ fields: ['location'] })). */
export async function placeLocation(placeId, sessionToken) {
  const data = await call(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?sessionToken=${encodeURIComponent(sessionToken)}`,
    { headers: { 'X-Goog-Api-Key': MAPS_KEY, 'X-Goog-FieldMask': 'location' } },
  );
  if (!data.location) throw new Error('No location');
  return { lat: data.location.latitude, lng: data.location.longitude };
}
