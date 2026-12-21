import Customer from "../models/customer.js";
import Setting from "../models/setting.js";
import logger from "../services/logger.js";
import { notify } from "../modules/notifications/notification.service.js";
import { NOTIFICATION_EVENTS } from "../modules/notifications/notification.constants.js";
import {
    calculateNextSaturdayMidnight,
    chargeWeeklySubscriptionFromWallet,
} from "../controller/customerAuthController.js";
import { creditWeeklyRewardIncome } from "../services/mlmService.js";

const DEFAULT_INTERVAL_MS = 60 * 1000; // Every minute, so the weekly deduction starts at 12:01
const REMINDER_INTERVAL_MS = 60 * 60 * 1000; // Reminders are checked hourly
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

let isRunning = false;
let lastReminderRunAt = 0;

const markNotified = (customerId, now) =>
    Customer.updateOne({ _id: customerId }, { $set: { "weeklySubscription.lastNotificationSentAt": now } });

async function sendRechargeNotification(customer, { title, message, key }) {
    try {
        await notify(NOTIFICATION_EVENTS.WEEKLY_RECHARGE_REQUIRED, {
            customerId: customer._id,
            messageId: key, // separate notification for each reminder
            title,
            message,
        });
    } catch (error) {
        logger.warn("[WeeklySubscriptionJob] Notification failed", { customerId: String(customer._id), message: error.message });
    }
}

/**
 * Saturday night 12:01 (IST): deduct the weekly fee from the wallet of every customer who is on the
 * weekly plan (has paid before). Wallet short → "add your recharge" notification, once for the week.
 * Keeps trying all week, so a server that was stopped on Saturday night does not skip anyone.
 */
async function renewFromWallets(now, weekStart, fee, customerId = null) {
    const customers = await Customer.find({
        ...(customerId ? { _id: customerId } : {}),
        isActive: true,
        "weeklySubscription.paidAt": { $ne: null },
        "weeklySubscription.expiresAt": { $lte: now },
        $or: [
            { "weeklySubscription.lastNotificationSentAt": null },
            { "weeklySubscription.lastNotificationSentAt": { $lt: weekStart } },
        ],
    }).select("_id name").lean();

    let charged = 0;
    let short = 0;
    for (const customer of customers) {
        try {
            await chargeWeeklySubscriptionFromWallet(customer._id);
            charged += 1;
        } catch (error) {
            if (error?.statusCode === 400) {
                short += 1;
                await markNotified(customer._id, now);
                await sendRechargeNotification(customer, {
                    title: "Add Your Recharge",
                    message: `Dear ${customer.name || "Customer"}, your wallet balance is not enough for the weekly subscription of ₹${fee}. Please add money to your wallet to recharge.`,
                    key: `weekly-renewal-${weekStart.getTime()}`,
                });
            } else if (error?.statusCode !== 409) {
                logger.error("[WeeklySubscriptionJob] Renewal failed", { customerId: String(customer._id), error: error.message });
            }
        }
    }
    if (customers.length) logger.info("[WeeklySubscriptionJob] Weekly renewal", { charged, short });
}

/** Expired / unpaid customers, and customers expiring within 24 hours without enough balance: one reminder per 20 hours. */
async function sendReminders(now, fee) {
    await Customer.updateMany(
        { "weeklySubscription.status": { $in: ["active", "due"] }, "weeklySubscription.expiresAt": { $lt: now } },
        { $set: { "weeklySubscription.status": "expired" } },
    );
    // Paid customers stay active until the cutoff.
    await Customer.updateMany(
        { "weeklySubscription.status": "due", "weeklySubscription.expiresAt": { $gte: now } },
        { $set: { "weeklySubscription.status": "active" } },
    );

    const customers = await Customer.find({
        isActive: true,
        $and: [
            {
                $or: [
                    {
                        "weeklySubscription.status": "active",
                        "weeklySubscription.expiresAt": { $lte: new Date(now.getTime() + DAY_MS) },
                        walletBalance: { $not: { $gte: fee } }, // enough balance → deducted automatically
                    },
                    { "weeklySubscription.status": { $in: ["due", "expired", "none"] } },
                ],
            },
            {
                $or: [
                    { "weeklySubscription.lastNotificationSentAt": null },
                    { "weeklySubscription.lastNotificationSentAt": { $lt: new Date(now.getTime() - 20 * 60 * 60 * 1000) } },
                ],
            },
        ],
    }).select("_id name walletBalance weeklySubscription").lean();

    for (const customer of customers) {
        const name = customer.name || "Customer";
        const enough = Number(customer.walletBalance || 0) >= fee;
        const message =
            customer.weeklySubscription?.status === "active"
                ? `Dear ${name}, your weekly subscription of ₹${fee} will be deducted from your wallet on Saturday night 12:00. Your balance is low, please add money to your wallet.`
                : enough
                    ? `Dear ${name}, your weekly subscription of ₹${fee} is due. Please pay it from your wallet.`
                    : `Dear ${name}, your weekly subscription of ₹${fee} is due. Please add money to your wallet to recharge.`;
        await markNotified(customer._id, now);
        await sendRechargeNotification(customer, {
            title: enough ? "Weekly Subscription Due" : "Add Your Recharge",
            message,
            key: `weekly-reminder-${now.getTime()}`,
        });
    }
}

export const checkCustomerWeeklySubscriptions = async (now = new Date()) => {
    if (isRunning) return;
    isRunning = true;
    try {
        const setting = await Setting.findOne().select("userWeeklySubscriptionFee").lean();
        const fee = Number(setting?.userWeeklySubscriptionFee ?? 50);
        if (fee <= 0) return;

        // Start of the running week = last Saturday night 12:00 (IST).
        const weekStart = new Date(calculateNextSaturdayMidnight(now).getTime() - WEEK_MS);
        const sinceWeekStart = now.getTime() - weekStart.getTime();
        if (sinceWeekStart < 60 * 1000) return; // 12:00 → 12:01
        await renewFromWallets(now, weekStart, fee);

        if (now.getTime() - lastReminderRunAt >= REMINDER_INTERVAL_MS) {
            lastReminderRunAt = now.getTime();
            await sendReminders(now, fee);
        }
    } catch (error) {
        logger.error("[WeeklySubscriptionJob] Error running weekly subscription job", { error: error.message });
    } finally {
        isRunning = false;
    }
};

/**
 * The same renewal for one customer, when they open the app. Covers the time the
 * scheduler is not running: the fee is still deducted, or the recharge notification sent.
 */
export const renewCustomerWeeklySubscriptionIfDue = async (customerId, now = new Date()) => {
    const setting = await Setting.findOne().select("userWeeklySubscriptionFee").lean();
    const fee = Number(setting?.userWeeklySubscriptionFee ?? 50);
    if (fee <= 0) return;
    const weekStart = new Date(calculateNextSaturdayMidnight(now).getTime() - WEEK_MS);
    if (now.getTime() - weekStart.getTime() < 60 * 1000) return; // 12:00 → 12:01
    await renewFromWallets(now, weekStart, fee, customerId);
};

export const getCustomerWeeklySubscriptionJobHandler = () => async () => {
    // Friday night 12:00: the week's MLM income → reward wallet.
    try {
        const credited = await creditWeeklyRewardIncome();
        if (credited) logger.info("[WeeklySubscriptionJob] Reward wallets updated", { credited });
    } catch (error) {
        logger.error("[WeeklySubscriptionJob] Reward wallet update failed", { error: error.message });
    }
    await checkCustomerWeeklySubscriptions();
};
export const getCustomerWeeklySubscriptionJobInterval = () => DEFAULT_INTERVAL_MS;
export const isCustomerWeeklySubscriptionJobEnabled = () => true;

export default checkCustomerWeeklySubscriptions;
