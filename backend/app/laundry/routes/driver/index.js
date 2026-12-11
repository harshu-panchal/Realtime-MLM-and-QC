import express from 'express';
import { requireDriver, requireApproved } from '../../middleware/auth.js';
import auth from './auth.js';
import profile from './profile.js';
import jobs from './jobs.js';
import history from './history.js';
import { pushRouter } from '../push.js';
import __sellers from './sellers.js';
import __requests from './requests.js';
import __payout from './payout.js';
import __remittance from './remittance.js';
import * as __notificationsInbox from '../notificationsInbox.js';

const router = express.Router();

router.use('/auth', auth);
router.use('/push', requireDriver, pushRouter('driver', (req) => req.driver._id));
router.use('/me', requireDriver, profile);
router.use('/sellers', requireDriver, __sellers);
router.use('/jobs', requireDriver, requireApproved, jobs);
router.use('/requests', requireDriver, requireApproved, __requests);
router.use('/history', requireDriver, requireApproved, history);
router.use('/payout', requireDriver, requireApproved, __payout);
router.use('/remittance', requireDriver, requireApproved, __remittance);
router.use(
  '/notifications',
  requireDriver,
  __notificationsInbox.inboxRouter('driver', (req) => req.driver._id),
);

export default router;
