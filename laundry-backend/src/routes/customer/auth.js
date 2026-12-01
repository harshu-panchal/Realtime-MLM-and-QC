const crypto = require('node:crypto');
const express = require('express');
const { Customer } = require('../../models/Customer');
const { CustomerSession } = require('../../models/CustomerSession');
const { requireCustomer } = require('../../middleware/customerAuth');
const { sendOtp, verifyOtp, sha256 } = require('../../utils/otp');
const { HttpError, text, parsePhone } = require('../../utils/http');

const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const router = express.Router();

const findByCode = (value) => {
  const code = text(value).toUpperCase();
  return code ? Customer.findOne({ referralCode: code, status: 'active' }) : null;
};

/** "ANITA482" */
async function newReferralCode(name) {
  const stem = name.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6) || 'FRESH';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = `${stem}${crypto.randomInt(100, 1000)}`;
    if (!(await Customer.exists({ referralCode: code }))) return code;
  }
  return `${stem}${crypto.randomInt(100000, 1000000)}`;
}

router.post('/otp', async (req, res) => {
  const phone = parsePhone(req.body?.phone);
  res.json({ sent: true, ...(await sendOtp(phone)) });
});

/** Shows whose network a new customer is about to join. */
router.get('/referrer', async (req, res) => {
  const sponsor = await findByCode(req.query.code);
  if (!sponsor) return res.json({ name: null });
  const [first, ...rest] = sponsor.name.split(' ');
  return res.json({ name: [first, rest.at(-1)?.[0]].filter(Boolean).join(' ') });
});

/** Logs in, or creates the account when a name is sent for a new number. */
router.post('/verify', async (req, res) => {
  const phone = parsePhone(req.body?.phone);
  const otp = text(req.body?.otp);
  if (!/^\d{4}$/.test(otp)) throw new HttpError(400, 'Enter the 4-digit OTP');
  const name = text(req.body?.name);
  const referralCode = text(req.body?.referralCode);
  let customer = await Customer.findOne({ phone });

  // Checked before the OTP is used up, so the code can be corrected.
  let sponsor = null;
  if (!customer && name) {
    if (name.length < 2 || name.length > 40) throw new HttpError(400, 'Enter your full name');
    sponsor = await findByCode(referralCode);
    if (referralCode && !sponsor) throw new HttpError(400, 'That referral code was not found');
  }

  await verifyOtp(phone, otp);

  if (!customer) {
    if (!name) throw new HttpError(404, 'No account uses this number. Create one.');
    customer = await Customer.create({
      name,
      phone,
      referralCode: await newReferralCode(name),
      sponsor: sponsor?._id ?? null,
      joinedAt: new Date(),
    });
  }
  if (customer.status === 'blocked') {
    throw new HttpError(403, 'This account is blocked. Contact support.');
  }

  const token = crypto.randomBytes(32).toString('base64url');
  await CustomerSession.create({
    tokenHash: sha256(token),
    customer: customer._id,
    expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS),
  });
  res.json({ token });
});

router.post('/logout', requireCustomer, async (req, res) => {
  await req.session.deleteOne();
  res.status(204).end();
});

module.exports = router;
