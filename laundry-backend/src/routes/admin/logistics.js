/** Admin → Laundry Logistics Settings, and one seller's preferences. */
const express = require('express');
const { Shop } = require('../../models/Shop');
const config = require('../../services/logisticsConfig');
const { requireId } = require('../../utils/query');
const { HttpError } = require('../../utils/http');

const router = express.Router();
const actor = (req) => req.admin?.email ?? req.get('x-admin-email') ?? 'admin';

router.get('/settings', async (_req, res) => {
  res.json({ ...(await config.readAdmin()), audit: await config.adminAudit() });
});

router.put('/settings', async (req, res) => {
  const result = await config.updateAdmin(req.body, actor(req));
  res.json({ ...result, audit: await config.adminAudit() });
});

async function findShop(req) {
  const shop = await Shop.findById(requireId(req.params.id, 'Shop'));
  if (!shop) throw new HttpError(404, 'Shop not found');
  return shop;
}

router.get('/shops/:id', async (req, res) => {
  res.json(await config.describeSeller(await findShop(req)));
});

/** The admin can set a seller's preferences, within the same rules the seller has. */
router.put('/shops/:id', async (req, res) => {
  const shop = await findShop(req);
  res.json(await config.updateSeller(shop, req.body, `admin:${actor(req)}`));
});

module.exports = router;
