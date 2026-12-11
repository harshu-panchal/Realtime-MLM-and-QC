import { AdminSession } from '../models/Admin.js';
import { sha256 } from '../utils/otp.js';
import { fromMainApi } from './gateway.js';
import { HttpError } from '../utils/http.js';

/** Loads the signed-in admin from the main API or the "Authorization: Bearer" header. */
async function requireAdmin(req, _res, next) {
  const gateway = fromMainApi(req, 'admin');
  if (gateway) {
    req.admin = { email: gateway.email || 'main-admin' };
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

export { requireAdmin };
