const express = require('express');
const { Job } = require('../../models/Job');
const { DriverPayout } = require('../../models/DriverPayout');
const { earnings } = require('../../services/driverEarnings');
const { dayKey, atTime, addDays } = require('../../utils/time');

const ON_TIME_DAYS = 30;
const LIST_LIMIT = 30;
const PAYOUT_LIMIT = 10;

const router = express.Router();

router.get('/', async (req, res) => {
  const driver = req.driver._id;
  const today = dayKey();
  // "This week" is the last seven days, including today.
  const weekStart = atTime(addDays(today, -6));
  const onTimeStart = atTime(addDays(today, -(ON_TIME_DAYS - 1)));
  const recent = { driver, status: 'done', closedAt: { $gte: onTimeStart } };

  const [week, owed, payouts, recentCount, onTimeCount, declined, cash, jobs] = await Promise.all([
    earnings({ driver, closedAt: { $gte: weekStart } }, { driver, awardedAt: { $gte: weekStart } }),
    // A personal (seller-owned) trip is settled by the seller directly, outside
    // this app, so it is never part of what the platform still owes the driver.
    earnings({ driver, assignmentType: { $ne: 'personal' }, payoutId: null }, { driver, payoutId: null }),
    DriverPayout.find({ driver }).sort({ at: -1 }).limit(PAYOUT_LIMIT),
    Job.countDocuments(recent),
    Job.countDocuments({ ...recent, onTime: true }),
    Job.countDocuments({ driver, status: 'declined', closedAt: { $gte: weekStart } }),
    Job.aggregate([
      {
        $match: {
          driver,
          status: 'done',
          'payment.method': 'cod',
          'payment.collected': { $gt: 0 },
          'payment.depositedAt': null,
        },
      },
      { $group: { _id: null, sum: { $sum: '$payment.collected' }, count: { $sum: 1 } } },
    ]),
    Job.find({ driver, status: { $in: ['done', 'missed'] } })
      .sort({ closedAt: -1 })
      .limit(LIST_LIMIT),
  ]);

  res.json({
    today,
    earnings: week,
    // Earned and not yet paid to the driver.
    owed: owed.total,
    payouts: payouts.map(({ id, amount, jobs: count, reference, at }) => ({
      id,
      amount,
      jobs: count,
      reference,
      at,
    })),
    jobsDone: week.jobs,
    onTimePercent: recentCount ? Math.round((onTimeCount / recentCount) * 100) : null,
    declined,
    cash: { amount: cash[0]?.sum ?? 0, orders: cash[0]?.count ?? 0 },
    jobs: jobs.map((job) => job.toClient()),
  });
});

module.exports = router;
