const crypto = require('node:crypto');
const { sha256 } = require('../utils/otp');

/**
 * True when the main project's API sent the request for someone with this role.
 * It has already checked their login and proves who it is with a key both
 * services share.
 */
function isFromMainApi(req, role) {
  const key = process.env.ADMIN_GATEWAY_KEY;
  const sent = req.get('x-gateway-key');
  // A short or missing key switches this way of signing in off.
  if (!key || key.length < 32 || !sent || req.get('x-gateway-role') !== role) return false;
  return crypto.timingSafeEqual(Buffer.from(sha256(sent)), Buffer.from(sha256(key)));
}

module.exports = { isFromMainApi };
