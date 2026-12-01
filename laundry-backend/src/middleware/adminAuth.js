const crypto = require('node:crypto');
const { AdminSession } = require('../models/Admin');
const { sha256 } = require('../utils/otp');
const { HttpError } = require('../utils/http');

/**
 * True when the main project's API sent the request. It has already checked the
 * admin's login and proves who it is with a key both services share.
 */
function isFromMainApi(req) {
  const key = process.env.ADMIN_GATEWAY_KEY;
  const sent = req.get('x-gateway-key');
  // A short or missing key switches this way of signing in off.
  if (!key || key.length < 32 || !sent) return false;
  return crypto.timingSafeEqual(Buffer.from(sha256(sent)), Buffer.from(sha256(key)));
}

/** Loads the signed-in admin from the main API or the "Authorization: Bearer" header. */
async function requireAdmin(req, _res, next) {
  if (isFromMainApi(req)) {
    req.admin = { email: req.get('x-admin-email') || 'main-admin' };
    return next();
  }

  const token = req.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  const session =
    token &&
    (await AdminSession.findOne({
      tokenHash: sha256(token),
      expiresAt: { $gt: new Date() },
    }).populate('admin'));

  if (!session?.admin) throw new HttpError(401, 'Log in to continue');
  req.admin = session.admin;
  req.session = session;
  next();
}

module.exports = { requireAdmin };
