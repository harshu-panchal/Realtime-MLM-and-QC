/** The driver app's "Request payout" action, for broadcast-trip earnings the platform owes. */
import express from 'express';
import { DriverPayoutRequest } from '../../models/DriverPayoutRequest.js';
import { owedToDriver, requestPayout } from '../../services/driverEarnings.js';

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

export default router;
