/** Seller → Settings → Pickup & Delivery Preferences. */
import express from 'express';
import * as config from '../../services/logisticsConfig.js';
import { HttpError } from '../../utils/http.js';

const router = express.Router();

router.use((req, _res, next) => {
  if (req.shop.status !== 'approved') throw new HttpError(403, 'This opens after admin approval');
  next();
});

router.get('/', async (req, res) => {
  res.json(await config.describeSeller(req.shop));
});

router.put('/', async (req, res) => {
  res.json(await config.updateSeller(req.shop, req.body, `shop:${req.shop.id}`));
});

export default router;
