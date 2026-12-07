/** The driver app's New Requests screen: zone broadcasts waiting for an answer. */
const express = require('express');
const broadcast = require('../../services/broadcast');
const { Job } = require('../../models/Job');

const router = express.Router();

router.get('/', async (req, res) => {
  res.json(await broadcast.listForDriver(req.driver));
});

router.post('/:id/accept', async (req, res) => {
  const job = await broadcast.accept(req.driver, req.params.id);
  res.json({ job: (await Job.findById(job._id)).toClient() });
});

router.post('/:id/reject', async (req, res) => {
  await broadcast.reject(req.driver, req.params.id);
  res.status(204).end();
});

module.exports = router;
