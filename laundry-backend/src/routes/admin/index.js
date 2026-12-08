const express = require('express');
const { requireAdmin } = require('../../middleware/adminAuth');
const { adminOfferRouter } = require('../offerRoutes');

const router = express.Router();

router.use('/auth', require('./auth'));
// Everything below is for signed-in admins only.
router.use(requireAdmin);
router.use('/dashboard', require('./dashboard'));
router.use('/orders', require('./orders'));
router.use('/customers', require('./customers'));
router.use('/drivers', require('./drivers'));
router.use('/assignments', require('./assignments'));
router.use('/logistics', require('./logistics'));
router.use('/catalog', require('./catalog'));
router.use('/categories', require('./categories'));
router.use('/subcategories', require('./subcategories'));
router.use('/offers', adminOfferRouter);
router.use('/banners', require('./banners'));
router.use('/billing', require('./billing'));
router.use('/zones', require('./zones'));
router.use('/shops', require('./shops'));
router.use('/live', require('./live'));
router.use('/referrals', require('./referrals'));
router.use('/finance', require('./finance'));
router.use('/reports', require('./reports'));
router.use('/notifications', require('./notifications'));
router.use('/content', require('./content'));

module.exports = router;
