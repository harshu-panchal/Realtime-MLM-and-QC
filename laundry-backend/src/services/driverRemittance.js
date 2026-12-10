/**
 * A broadcast driver's "I paid the admin" report for the COD cash they are
 * left holding after keeping their own trip pay (see
 * services/driverEarnings.settleCashCollection). The driver pays outside the
 * app (UPI/bank transfer) and reports the reference here; the admin confirms
 * after checking it arrived, or rejects so the driver can try again.
 */
const { Job } = require('../models/Job');
const { DriverRemittance } = require('../models/DriverRemittance');
const { UNDEPOSITED_CASH } = require('./driverStats');
const { round2 } = require('./billing');
const { HttpError } = require('../utils/http');

/** What this driver currently owes the admin: COD cash kept after their own trip pay, not yet confirmed deposited. */
async function owedByDriver(driver) {
  const [row] = await Job.aggregate([
    { $match: { driver: driver._id, ...UNDEPOSITED_CASH } },
    { $group: { _id: null, amount: { $sum: '$payment.netOwed' }, jobs: { $sum: 1 } } },
  ]);
  return { amount: round2(row?.amount ?? 0), jobs: row?.jobs ?? 0 };
}

/** Driver reports they paid the admin outside the app; one pending remittance at a time. */
async function requestRemittance(driver, { reference }) {
  const existing = await DriverRemittance.findOne({ driver: driver._id, status: 'pending' });
  if (existing) throw new HttpError(409, 'A remittance is already pending');

  const owed = await owedByDriver(driver);
  if (owed.amount <= 0) throw new HttpError(409, 'There is no cash owed to the admin right now');

  return DriverRemittance.create({ driver: driver._id, amount: owed.amount, jobs: owed.jobs, reference });
}

/**
 * Admin confirms a pending remittance: marks that driver's currently-owed
 * cash deposited. Re-reads what is owed rather than trusting the stored
 * snapshot, since more COD cash may have piled up since the driver asked.
 */
async function confirmRemittance(request, { decidedBy, expected = null } = {}) {
  const claimed = await DriverRemittance.findOneAndUpdate(
    { _id: request._id, status: 'pending' },
    { status: 'confirmed', decidedAt: new Date(), decidedBy },
    { returnDocument: 'after' },
  );
  if (!claimed) throw new HttpError(409, 'This remittance has already been decided');

  const owed = await owedByDriver({ _id: claimed.driver });
  if (expected !== null && expected !== undefined && Math.abs(owed.amount - expected) > 0.001) {
    await DriverRemittance.updateOne(
      { _id: claimed._id, status: 'confirmed' },
      { status: 'pending', decidedAt: null, decidedBy: null },
    );
    throw new HttpError(409, 'The amount owed has changed. Check it and try again.');
  }

  await Job.updateMany({ driver: claimed.driver, ...UNDEPOSITED_CASH }, { 'payment.depositedAt': new Date() });
  // The confirmed record reflects what was actually settled, which may be
  // more than the driver's original report if cash piled up in the meantime.
  claimed.set({ amount: owed.amount, jobs: owed.jobs });
  await claimed.save();
  return claimed;
}

/** Admin rejects a pending remittance; the driver can submit again. */
async function rejectRemittance(request, { decidedBy }) {
  const claimed = await DriverRemittance.findOneAndUpdate(
    { _id: request._id, status: 'pending' },
    { status: 'rejected', decidedAt: new Date(), decidedBy },
    { returnDocument: 'after' },
  );
  if (!claimed) throw new HttpError(409, 'This remittance has already been decided');
  return claimed;
}

module.exports = { owedByDriver, requestRemittance, confirmRemittance, rejectRemittance };
