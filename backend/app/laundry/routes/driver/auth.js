import crypto from 'node:crypto';
import express from 'express';
import { Driver } from '../../models/Driver.js';
import { SellerDriverLink } from '../../models/SellerDriverLink.js';
import { Session } from '../../models/Session.js';
import { assertMayRegister } from '../../services/sellerDrivers.js';
import { requireDriver } from '../../middleware/auth.js';
import { sendOtp, verifyOtp, sha256 } from '../../utils/otp.js';
import { HttpError, text, parsePhone } from '../../utils/http.js';

const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const router = express.Router();

async function startSession(driver) {
  const token = crypto.randomBytes(32).toString('base64url');
  await Session.create({
    tokenHash: sha256(token),
    driver: driver._id,
    expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS),
  });
  return { token, driver: driver.toClient() };
}

const parseOtp = (value) => {
  const otp = text(value);
  if (!/^\d{4}$/.test(otp)) throw new HttpError(400, 'Enter the 4-digit OTP');
  return otp;
};

router.post('/otp', async (req, res) => {
  const phone = parsePhone(req.body?.phone);
  const existing = await Driver.findOne({ phone }).select('loginMethod');
  if (existing?.loginMethod === 'password') {
    throw new HttpError(403, 'This number logs in with a password given by your shop, not an OTP.');
  }
  res.json({ sent: true, ...(await sendOtp(phone)) });
});

router.post('/login', async (req, res) => {
  const phone = parsePhone(req.body?.phone);
  await verifyOtp(phone, parseOtp(req.body?.otp));

  const driver = await Driver.findOne({ phone });
  if (!driver) {
    throw new HttpError(404, 'This number is not registered. Register as a new driver.');
  }
  if (driver.loginMethod === 'password') {
    throw new HttpError(403, 'This number logs in with a password given by your shop, not an OTP.');
  }
  if (driver.status === 'blocked') {
    throw new HttpError(403, 'This account is blocked. Contact support.');
  }
  res.json(await startSession(driver));
});

/** For a driver a seller created directly: phone + the password the seller gave them, no OTP. */
router.post('/password-login', async (req, res) => {
  const phone = parsePhone(req.body?.phone);
  const password = text(req.body?.password);
  if (!password) throw new HttpError(400, 'Enter the password');

  const driver = await Driver.findOne({ phone, loginMethod: 'password' }).select('+password');
  if (!driver || !(await driver.comparePassword(password))) {
    throw new HttpError(401, 'Wrong phone number or password');
  }
  if (driver.status === 'blocked') {
    throw new HttpError(403, 'This account is blocked. Contact support.');
  }
  res.json(await startSession(driver));
});

router.post('/register', async (req, res) => {
  const phone = parsePhone(req.body?.phone);
  const name = text(req.body?.name);
  if (name.length < 2 || name.length > 60) throw new HttpError(400, 'Enter your full name');
  const otp = parseOtp(req.body?.otp);

  await verifyOtp(phone, otp);
  await assertMayRegister(phone);

  try {
    const driver = await Driver.create({ name, phone });
    await SellerDriverLink.updateMany(
      { phone, driver: null, status: { $in: ['invited', 'active'] } },
      { $set: { driver: driver._id } },
    ).catch(() => {});
    res.status(201).json(await startSession(driver));
  } catch (err) {
    if (err.code === 11000) {
      throw new HttpError(409, 'This number is already registered. Log in instead.');
    }
    throw err;
  }
});

router.post('/logout', requireDriver, async (req, res) => {
  await req.session.deleteOne();
  // A driver who has logged out takes no requests and is not followed.
  await req.driver.constructor.updateOne(
    { _id: req.driver._id },
    { online: false, $unset: { location: 1 } },
  );
  res.status(204).end();
});

export default router;
