/** The driver app's "Pay admin" action for COD cash kept after their own trip pay. */
import express from 'express';
import { DriverRemittance } from '../../models/DriverRemittance.js';
import { owedByDriver, requestRemittance } from '../../services/driverRemittance.js';
import { HttpError, text } from '../../utils/http.js';

const router = express.Router();

router.get('/', async (req, res) => {
  const [owed, requests] = await Promise.all([
    owedByDriver(req.driver),
    DriverRemittance.find({ driver: req.driver._id }).sort({ requestedAt: -1 }).limit(10),
  ]);
  res.json({
    owed: owed.amount,
    jobs: owed.jobs,
    requests: requests.map(({ id, amount, jobs, reference, status, requestedAt, decidedAt }) => ({
      id,
      amount,
      jobs,
      reference,
      status,
      requestedAt,
      decidedAt,
    })),
  });
});

router.post('/', async (req, res) => {
  const reference = text(req.body?.reference);
  if (reference.length < 3 || reference.length > 60) {
    throw new HttpError(400, 'Enter the payment reference (3 to 60 characters)');
  }
  const remittance = await requestRemittance(req.driver, { reference });
  res.status(201).json({
    id: remittance.id,
    amount: remittance.amount,
    jobs: remittance.jobs,
    status: remittance.status,
  });
});

export default router;
