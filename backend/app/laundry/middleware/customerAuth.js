import { CustomerSession } from '../models/CustomerSession.js';
import { sha256 } from '../utils/otp.js';
import { HttpError } from '../utils/http.js';
import { isFromMainApi } from './gateway.js';
import { mainAppCustomer } from '../services/mainAppCustomer.js';

const BLOCKED = 'This account is blocked. Contact support.';

/** Loads the signed-in customer from the main API or the "Authorization: Bearer" header. */
async function requireCustomer(req, _res, next) {
  if (isFromMainApi(req, 'customer')) {
    req.customer = await mainAppCustomer(req);
    if (req.customer.status === 'blocked') throw new HttpError(403, BLOCKED);
    return next();
  }

  const token = req.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  const session =
    token &&
    (await CustomerSession.findOne({
      tokenHash: sha256(token),
      expiresAt: { $gt: new Date() },
    }).populate('customer'));

  if (!session?.customer) throw new HttpError(401, 'Log in to continue');
  if (session.customer.status === 'blocked') {
    throw new HttpError(403, BLOCKED);
  }

  req.customer = session.customer;
  req.session = session;
  next();
}

export { requireCustomer };
