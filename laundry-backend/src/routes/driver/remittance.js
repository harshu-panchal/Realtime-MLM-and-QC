/** The driver app's "Pay admin" action for COD cash kept after their own trip pay. */
const express = require('express');
const { DriverRemittance } = require('../../models/DriverRemittance');
const { owedByDriver, requestRemittance } = require('../../services/driverRemittance');
const { HttpError, text } = require('../../utils/http');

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

module.exports = router;
