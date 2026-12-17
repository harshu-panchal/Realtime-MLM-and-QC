/** Admin: the one radius (km) that decides which shops a customer can see. */
import express from 'express';
import { getSettings } from '../../models/Settings.js';
import { HttpError } from '../../utils/http.js';

const router = express.Router();

router.get('/', async (_req, res) => {
  const settings = await getSettings();
  res.json({ radiusKm: settings.discovery.radiusKm });
});

router.put('/', async (req, res) => {
  const radiusKm = Math.round(Number(req.body?.radiusKm) * 10) / 10;
  if (!(radiusKm >= 1 && radiusKm <= 100)) {
    throw new HttpError(400, 'The service radius must be between 1 and 100 km');
  }
  const settings = await getSettings();
  settings.discovery.radiusKm = radiusKm;
  await settings.save();
  res.json({ radiusKm: settings.discovery.radiusKm });
});

export default router;
