const { Job } = require('../models/Job');
const { Incentive } = require('../models/Incentive');
const { DriverPayout } = require('../models/DriverPayout');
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
const PLATFORM_PAYABLE = { assignmentType: { $ne: 'personal' } };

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
 * Records a payment of everything a driver is owed. `expected` is the amount the
 * admin saw; if more was earned meanwhile, nothing is recorded.
 */
async function payDriver(driver, { expected, reference, paidBy }) {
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
    if (Math.abs(sum.total - expected) > 0.001) {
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

module.exports = { tripTotals, earnings, unpaidByDriver, payDriver };
