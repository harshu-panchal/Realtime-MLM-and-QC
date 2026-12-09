/** The driver app's "Request payout" action, for broadcast-trip earnings the platform owes. */
const express = require('express');
const { DriverPayoutRequest } = require('../../models/DriverPayoutRequest');
const { owedToDriver, requestPayout } = require('../../services/driverEarnings');

const router = express.Router();

router.get('/', async (req, res) => {
  const [owed, requests] = await Promise.all([
    owedToDriver(req.driver),
    DriverPayoutRequest.find({ driver: req.driver._id }).sort({ requestedAt: -1 }).limit(10),
  ]);
  res.json({
    owed: owed.total,
    requests: requests.map(({ id, amount, jobs, status, requestedAt, decidedAt }) => ({
      id,
      amount,
      jobs,
      status,
      requestedAt,
      decidedAt,
    })),
  });
});

router.post('/', async (req, res) => {
  const request = await requestPayout(req.driver);
  res.status(201).json({ id: request.id, amount: request.amount, jobs: request.jobs, status: request.status });
});

module.exports = router;
