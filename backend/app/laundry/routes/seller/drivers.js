/** Seller panel → Driver Management → My Drivers. */
import express from 'express';
import * as sellerDrivers from '../../services/sellerDrivers.js';
import * as driverPricing from '../../services/sellerDriverPricing.js';

const router = express.Router();

router.get('/', async (req, res) => {
  res.json({ drivers: await sellerDrivers.listForShop(req.shop._id) });
});

router.get('/pricing', async (req, res) => {
  res.json(await driverPricing.describe(req.shop));
});

router.put('/pricing', async (req, res) => {
  res.json(await driverPricing.update(req.shop, req.body, `shop:${req.shop.id}`));
});

router.post('/', async (req, res) => {
  const { existingDriver } = await sellerDrivers.invite(req.shop, req.body);
  const drivers = await sellerDrivers.listForShop(req.shop._id);
  res.status(201).json({
    drivers,
    message: existingDriver
      ? 'Invitation sent. The driver can accept it in the driver app.'
      : 'Invitation saved. The driver needs to register in the driver app with this number.',
  });
});

router.delete('/:id', async (req, res) => {
  await sellerDrivers.remove(req.shop._id, req.params.id);
  res.json({ drivers: await sellerDrivers.listForShop(req.shop._id) });
});

export default router;
