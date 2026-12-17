import express from 'express';
import { Driver } from '../../models/Driver.js';
import { Shop } from '../../models/Shop.js';
import { getSettings } from '../../models/Settings.js';
import { driverStats, activity } from '../../services/driverStats.js';
import { hasPoint } from '../../services/distance.js';
import { isFresh } from '../../services/location.js';
import { HttpError, parseWholeNumber } from '../../utils/http.js';

const router = express.Router();

async function respond(res) {
  const [drivers, shops, settings, statsFor] = await Promise.all([
    Driver.find({ status: 'approved', online: true }).sort({ name: 1 }),
    Shop.find({ status: 'approved' }).select('name location'),
    getSettings(),
    driverStats(),
  ]);
  const { billing, dispatch, discovery } = settings.toObject();

  res.json({
    drivers: drivers.map((driver) => {
      const live = isFresh(driver.location);
      const stats = statsFor(driver._id);
      return {
        id: driver.id,
        name: driver.name,
        phone: driver.phone,
        activity: activity(driver, stats),
        openJobs: stats.openJobs,
        live,
        seenAt: driver.location?.at ?? null,
        location: driver.location ? { lat: driver.location.lat, lng: driver.location.lng } : null,
      };
    }),
    // Drawn as a service-radius circle around each shop.
    serviceRadiusKm: discovery.radiusKm,
    shops: [
      { name: 'Main shop', ...billing.shop },
      ...shops.map((shop) => ({ name: shop.name, ...shop.location?.toObject() })),
    ].filter(hasPoint),
    dispatch,
  });
}

router.get('/', (_req, res) => respond(res));

router.put('/dispatch', async (req, res) => {
  const body = req.body ?? {};
  if (typeof body.enabled !== 'boolean') throw new HttpError(400, 'Invalid request');
  const radiusKm = Math.round(Number(body.radiusKm) * 10) / 10;
  if (!(radiusKm >= 0.5 && radiusKm <= 100)) {
    throw new HttpError(400, 'The search radius must be between 0.5 and 100 km');
  }

  const settings = await getSettings();
  settings.dispatch = {
    enabled: body.enabled,
    radiusKm,
    offerSeconds: parseWholeNumber(body.offerSeconds, { label: 'Time to answer', min: 30, max: 900 }),
    leadMinutes: parseWholeNumber(body.leadMinutes, { label: 'Search start', min: 0, max: 1440 }),
  };
  await settings.save();
  await respond(res);
});

export default router;
