/** Expires due laundry weekly subscriptions and reminds customers to pay, same cadence as the main app's job. */
import Setting from '../../models/setting.js';
import { Customer } from '../models/Customer.js';
import { getSettings } from '../models/Settings.js';
import { notify } from './notifications.js';

const CHECK_INTERVAL_MS = 60 * 60 * 1000; // hourly

async function checkWeeklySubscriptions() {
  try {
    const setting = await Setting.findOne().lean();
    const fee = Number(setting?.userWeeklySubscriptionFee ?? 0);
    if (fee <= 0) return;

    const now = new Date();

    await Customer.updateMany(
      {
        'weeklySubscription.status': { $in: ['active', 'due'] },
        'weeklySubscription.expiresAt': { $lt: now },
      },
      { $set: { 'weeklySubscription.status': 'expired' } },
    );

    const twentyFourHoursAhead = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const twentyHoursAgo = new Date(now.getTime() - 20 * 60 * 60 * 1000);

    const dueCustomers = await Customer.find({
      status: 'active',
      $and: [
        {
          $or: [
            { 'weeklySubscription.status': 'active', 'weeklySubscription.expiresAt': { $lte: twentyFourHoursAhead } },
            { 'weeklySubscription.status': { $in: ['due', 'expired', 'none'] } },
          ],
        },
        {
          $or: [
            { 'weeklySubscription.lastNotificationSentAt': { $exists: false } },
            { 'weeklySubscription.lastNotificationSentAt': null },
            { 'weeklySubscription.lastNotificationSentAt': { $lt: twentyHoursAgo } },
          ],
        },
      ],
    }).select('_id weeklySubscription');

    if (!dueCustomers.length) return;

    const { autoNotifications } = await getSettings();

    for (const customer of dueCustomers) {
      await notify('subscription.due', customer._id, { amount: fee }, autoNotifications).catch((err) =>
        console.warn('Laundry subscription reminder failed:', err.message),
      );

      await Customer.updateOne(
        { _id: customer._id },
        {
          $set: {
            ...(customer.weeklySubscription?.status === 'active' ? { 'weeklySubscription.status': 'due' } : {}),
            'weeklySubscription.lastNotificationSentAt': now,
          },
        },
      );
    }
  } catch (err) {
    console.error('Laundry weekly subscription job error:', err.message);
  }
}

function startSubscriptionJob() {
  const timer = setInterval(() => {
    checkWeeklySubscriptions().catch((err) => console.error('Laundry subscription job error:', err.message));
  }, CHECK_INTERVAL_MS);
  timer.unref();
}

export { checkWeeklySubscriptions, startSubscriptionJob };
