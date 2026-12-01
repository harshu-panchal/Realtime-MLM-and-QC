const express = require('express');
const { requireCustomer } = require('../../middleware/customerAuth');
const { customerOfferRouter } = require('../offerRoutes');

const router = express.Router();

router.use('/auth', require('./auth'));
router.use('/offers', customerOfferRouter);
// Everything below is for signed-in customers only.
router.use(requireCustomer);
router.use('/me', require('./profile'));
router.use(require('./orders'));
router.use('/payments', require('./payments'));
router.use(require('./wallet'));

module.exports = router;
