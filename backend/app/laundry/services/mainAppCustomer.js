import { Customer } from '../models/Customer.js';
import { newReferralCode } from './referralCode.js';
import { text, parsePhone } from '../utils/http.js';

function readName(value) {
  const name = String(value || '').trim().slice(0, 40);
  return name.length >= 2 ? name : 'Customer';
}

/**
 * The laundry account of a customer signed in to the main project, matched by the
 * phone number it verified. Created on their first visit.
 */
async function mainAppCustomer(req) {
  const phone = parsePhone(req.laundryGateway?.phone);
  const existing = await Customer.findOne({ phone });
  if (existing) return existing;

  const name = readName(req.laundryGateway?.name);
  const code = text(req.laundryGateway?.referralCode).toUpperCase();
  const sponsor = code ? await Customer.findOne({ referralCode: code, status: 'active' }) : null;
  try {
    return await Customer.create({
      name,
      phone,
      referralCode: await newReferralCode(name),
      sponsor: sponsor?._id ?? null,
      joinedAt: new Date(),
    });
  } catch (err) {
    // The app's first requests arrive together; another one created the account.
    const created = err.code === 11000 && (await Customer.findOne({ phone }));
    if (created) return created;
    throw err;
  }
}

export { mainAppCustomer };
