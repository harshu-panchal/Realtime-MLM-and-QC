/** The driver app: invitations from sellers and the sellers a driver works for. */
const express = require('express');
const sellerDrivers = require('../../services/sellerDrivers');

const router = express.Router();

router.get('/', async (req, res) => {
  res.json(await sellerDrivers.listForDriver(req.driver));
});

router.post('/:id/accept', async (req, res) => {
  await sellerDrivers.answer(req.driver, req.params.id, true);
  res.json(await sellerDrivers.listForDriver(req.driver));
});

router.post('/:id/decline', async (req, res) => {
  await sellerDrivers.answer(req.driver, req.params.id, false);
  res.json(await sellerDrivers.listForDriver(req.driver));
});

router.delete('/:id', async (req, res) => {
  await sellerDrivers.leave(req.driver, req.params.id);
  res.json(await sellerDrivers.listForDriver(req.driver));
});

module.exports = router;
