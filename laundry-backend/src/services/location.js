/** Live positions sent by the apps. */
const { HttpError } = require('../utils/http');

// A position older than this no longer says where someone is.
const FRESH_MS = 2 * 60 * 1000;

const isFresh = (location) => Boolean(location?.at) && Date.now() - location.at.getTime() < FRESH_MS;

/** A position from a request body: { lat, lng, accuracy? }. */
function readPoint(body) {
  const { lat, lng, accuracy } = body ?? {};
  if (typeof lat !== 'number' || typeof lng !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) {
    throw new HttpError(400, 'Invalid location');
  }
  return { lat, lng, accuracy: accuracy >= 0 ? Math.round(accuracy) : undefined };
}

module.exports = { FRESH_MS, isFresh, readPoint };
