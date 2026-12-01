const { CustomerSession } = require('../models/CustomerSession');
const { sha256 } = require('../utils/otp');
const { HttpError } = require('../utils/http');

/** Loads the signed-in customer from the "Authorization: Bearer" header. */
async function requireCustomer(req, _res, next) {
  const token = req.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  const session =
    token &&
    (await CustomerSession.findOne({
      tokenHash: sha256(token),
      expiresAt: { $gt: new Date() },
    }).populate('customer'));

  if (!session?.customer) throw new HttpError(401, 'Log in to continue');
  if (session.customer.status === 'blocked') {
    throw new HttpError(403, 'This account is blocked. Contact support.');
  }

  req.customer = session.customer;
  req.session = session;
  next();
}

module.exports = { requireCustomer };
