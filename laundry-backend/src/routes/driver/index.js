const express = require('express');
const { requireDriver, requireApproved } = require('../../middleware/auth');
const auth = require('./auth');
const profile = require('./profile');
const jobs = require('./jobs');
const history = require('./history');
const { pushRouter } = require('../push');

const router = express.Router();

router.use('/auth', auth);
router.use('/push', requireDriver, pushRouter('driver', (req) => req.driver._id));
router.use('/me', requireDriver, profile);
router.use('/sellers', requireDriver, require('./sellers'));
router.use('/jobs', requireDriver, requireApproved, jobs);
router.use('/requests', requireDriver, requireApproved, require('./requests'));
router.use('/history', requireDriver, requireApproved, history);
router.use('/payout', requireDriver, requireApproved, require('./payout'));
router.use('/remittance', requireDriver, requireApproved, require('./remittance'));
router.use(
  '/notifications',
  requireDriver,
  require('../notificationsInbox').inboxRouter('driver', (req) => req.driver._id),
);

module.exports = router;
