const express = require('express');
const offerController = require('../controllers/offerController');
const { requireAdmin } = require('../middleware/adminAuth');
const { requireCustomer } = require('../middleware/customerAuth');
const { offerUpload } = require('../middleware/upload');

/** Admin routes mounted at /api/admin/offers */
const adminOfferRouter = express.Router();
adminOfferRouter.use(requireAdmin);
adminOfferRouter.get('/redemptions', offerController.listRedemptions);
adminOfferRouter.get('/analytics/export', offerController.exportAnalyticsCsv);
adminOfferRouter.get('/analytics', offerController.getAnalytics);
adminOfferRouter.get('/settings', offerController.getOfferSettings);
adminOfferRouter.put('/settings', offerController.updateOfferSettings);
adminOfferRouter.get('/', offerController.listOffers);
adminOfferRouter.post('/', offerUpload.single('bannerImage'), offerController.createOffer);
adminOfferRouter.get('/:id', offerController.getOffer);
adminOfferRouter.put('/:id', offerUpload.single('bannerImage'), offerController.updateOffer);
adminOfferRouter.patch('/:id/status', offerController.updateOfferStatus);
adminOfferRouter.delete('/:id', offerController.deleteOffer);

/** Customer offer routes mounted at /api/offers (and /api/customer/offers) */
const customerOfferRouter = express.Router();
// Public banner image endpoint (non-sensitive promotional graphics, like /api/banners/:id/image)
customerOfferRouter.get('/:id/image', offerController.getOfferImage);
customerOfferRouter.use(requireCustomer);
customerOfferRouter.get('/available', offerController.getAvailableOffers);
customerOfferRouter.post('/validate', offerController.validateOffer);
customerOfferRouter.post('/preview', offerController.previewOffer);

module.exports = { adminOfferRouter, customerOfferRouter };
