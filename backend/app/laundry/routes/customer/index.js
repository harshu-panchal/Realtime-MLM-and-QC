import express from 'express';
import { requireCustomer } from '../../middleware/customerAuth.js';
import { customerOfferRouter } from '../offerRoutes.js';
import { pushRouter } from '../push.js';
import __auth from './auth.js';
import __profile from './profile.js';
import __orders from './orders.js';
import __payments from './payments.js';
import __wallet from './wallet.js';
import __subscription from './subscription.js';

const router = express.Router();

router.use('/auth', __auth);
router.use('/offers', customerOfferRouter);
// Everything below is for signed-in customers only.
router.use(requireCustomer);
router.use('/push', pushRouter('customer', (req) => req.customer._id));
router.use('/me', __profile);
router.use(__orders);
router.use('/payments', __payments);
router.use(__wallet);
router.use('/subscription', __subscription);

export default router;
