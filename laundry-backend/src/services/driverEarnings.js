const { Job } = require('../models/Job');
const { Incentive } = require('../models/Incentive');
const { DriverPayout } = require('../models/DriverPayout');
const { DriverPayoutRequest } = require('../models/DriverPayoutRequest');
const { round2 } = require('./billing');
const { HttpError } = require('../utils/http');

const ZERO = { jobs: 0, gross: 0, commission: 0, commissionGst: 0, net: 0 };

/** Totals of trip pay for the matching jobs, grouped by `groupBy`. */
async function tripTotals(match, groupBy = null) {
  const rows = await Job.aggregate([
    { $match: { status: 'done', ...match } },
    {
      $group: {
        _id: groupBy,
        jobs: { $sum: 1 },
        // Older jobs have no breakdown: their earning was the whole fee.
        gross: { $sum: { $ifNull: ['$pay.gross', '$earning'] } },
        commission: { $sum: { $ifNull: ['$pay.commission', 0] } },
        commissionGst: { $sum: { $ifNull: ['$pay.commissionGst', 0] } },
        net: { $sum: '$earning' },
      },
    },
  ]);
  return rows.map((row) => ({
    ...row,
    gross: round2(row.gross),
    commission: round2(row.commission),
    commissionGst: round2(row.commissionGst),
    net: round2(row.net),
  }));
}

async function incentiveTotals(match, groupBy = null) {
  return Incentive.aggregate([{ $match: match }, { $group: { _id: groupBy, total: { $sum: '$amount' } } }]);
}

/** Trip pay and incentives for a match, with what the driver receives in all. */
async function earnings(match, incentiveMatch) {
  const [[trips = ZERO], [incentive]] = await Promise.all([
    tripTotals(match),
    incentiveTotals(incentiveMatch),
  ]);
  const incentives = incentive?.total ?? 0;
  const { jobs, gross, commission, commissionGst, net } = trips;
  return { jobs, gross, commission, commissionGst, incentives, total: round2(net + incentives) };
}

// A personal (seller-owned) driver's trip pay is settled by the seller
// directly, outside the app: the platform never owes it and never pays it out.
// A broadcast driver's cash-settled job (settleCashCollection below) was
// already kept by the driver out of COD cash, so it is excluded the same way.
const PLATFORM_PAYABLE = { assignmentType: { $ne: 'personal' }, cashSettled: { $ne: true } };

/** What each driver is still owed, keyed by driver id. */
async function unpaidByDriver() {
  const [trips, incentives] = await Promise.all([
    tripTotals({ ...PLATFORM_PAYABLE, payoutId: null }, '$driver'),
    incentiveTotals({ payoutId: null }, '$driver'),
  ]);
  const owed = new Map(trips.map((t) => [String(t._id), { ...t, incentives: 0 }]));
  for (const row of incentives) {
    const id = String(row._id);
    owed.set(id, { ...(owed.get(id) ?? ZERO), incentives: row.total });
  }
  for (const row of owed.values()) row.amount = round2(row.net + row.incentives);
  return owed;
}

/**
 * Records a payment of everything a driver is owed. When `expected` is given,
 * nothing is recorded if what is owed has changed since the caller last looked.
 */
async function payDriver(driver, { expected = null, reference, paidBy }) {
  const payout = new DriverPayout({ driver: driver._id });
  const unpaid = { driver: driver._id, payoutId: null };
  const mine = { driver: driver._id, payoutId: payout._id };
  // Claiming the rows first stops two payouts from including the same job.
  const release = () =>
    Promise.all([
      Job.updateMany(mine, { payoutId: null }),
      Incentive.updateMany(mine, { payoutId: null }),
    ]);

  try {
    await Promise.all([
      Job.updateMany({ ...unpaid, ...PLATFORM_PAYABLE, status: 'done' }, { payoutId: payout._id }),
      Incentive.updateMany(unpaid, { payoutId: payout._id }),
    ]);
    const sum = await earnings(mine, mine);
    if (sum.total <= 0) throw new HttpError(409, 'Nothing is owed to this driver');
    if (expected !== null && expected !== undefined && Math.abs(sum.total - expected) > 0.001) {
      throw new HttpError(409, 'The amount has changed. Check it and try again.');
    }
    payout.set({ ...sum, amount: sum.total, reference, paidBy, at: new Date() });
    await payout.save();
  } catch (err) {
    await release();
    throw err;
  }
  return payout;
}

/** What this driver is currently owed by the platform (bulk, all unpaid broadcast trips). */
const owedToDriver = (driver) =>
  earnings({ driver: driver._id, ...PLATFORM_PAYABLE, payoutId: null }, { driver: driver._id, payoutId: null });

/**
 * A broadcast driver who collects COD cash keeps their own trip pay out of it
 * before handing the rest to the admin, instead of the platform paying it out
 * separately later. Called once, when the delivery leg that collected the
 * cash is marked done: nets this driver's trip pay on every one of the
 * order's done, not-yet-paid jobs against what was collected (covering both
 * legs when the same driver did the pickup too), marks those jobs
 * `cashSettled` so PLATFORM_PAYABLE never also pays them out, and records
 * what is left owed to the admin on the job that collected the cash — see
 * services/driverStats.UNDEPOSITED_CASH and services/driverRemittance.
 */
async function settleCashCollection(job, collected) {
  const siblings = await Job.find({
    orderId: job.orderId,
    driver: job.driver,
    status: 'done',
    payoutId: null,
    cashSettled: { $ne: true },
    _id: { $ne: job._id },
  }).select('_id earning');

  const kept = round2((job.earning ?? 0) + siblings.reduce((sum, j) => sum + (j.earning ?? 0), 0));
  const netOwed = round2(Math.max(collected - kept, 0));

  const ids = [job._id, ...siblings.map((j) => j._id)];
  await Job.updateMany({ _id: { $in: ids } }, { cashSettled: true });
  await Job.updateOne({ _id: job._id }, { 'payment.netOwed': netOwed });
  return { kept, netOwed };
}

/** Driver asks to be paid everything owed so far; one pending request at a time. */
async function requestPayout(driver) {
  const existing = await DriverPayoutRequest.findOne({ driver: driver._id, status: 'pending' });
  if (existing) throw new HttpError(409, 'A payout request is already pending');

  const owed = await owedToDriver(driver);
  if (owed.total <= 0) throw new HttpError(409, 'Nothing is owed to you yet');

  return DriverPayoutRequest.create({ driver: driver._id, amount: owed.total, jobs: owed.jobs });
}

/** Admin approves a pending request: pays the driver everything currently owed. */
async function approvePayoutRequest(request, { paidBy, expected = null } = {}) {
  const claimed = await DriverPayoutRequest.findOneAndUpdate(
    { _id: request._id, status: 'pending' },
    { status: 'approved', decidedAt: new Date(), decidedBy: paidBy },
    { returnDocument: 'after' },
  );
  if (!claimed) throw new HttpError(409, 'This request has already been decided');

  let payout;
  try {
    payout = await payDriver(
      { _id: claimed.driver },
      { expected, reference: `Payout request ${claimed._id}`, paidBy },
    );
  } catch (err) {
    await DriverPayoutRequest.updateOne(
      { _id: claimed._id, status: 'approved', payout: null },
      { status: 'pending', decidedAt: null, decidedBy: null },
    ).catch(() => {});
    throw err;
  }

  claimed.payout = payout._id;
  await claimed.save();
  if (typeof request.set === 'function') request.set(claimed.toObject());
  return payout;
}

/** Admin rejects a pending request; the driver can request again later. */
async function rejectPayoutRequest(request, { decidedBy }) {
  request.set({ status: 'rejected', decidedAt: new Date(), decidedBy });
  await request.save();
}

module.exports = {
  tripTotals,
  earnings,
  unpaidByDriver,
  payDriver,
  owedToDriver,
  requestPayout,
  approvePayoutRequest,
  rejectPayoutRequest,
  settleCashCollection,
  PLATFORM_PAYABLE,
};
