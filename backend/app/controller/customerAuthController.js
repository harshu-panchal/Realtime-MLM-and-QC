import Customer from "../models/customer.js";
import Setting from "../models/setting.js";
import Transaction from "../models/transaction.js";
import Order from "../models/order.js";
import LedgerEntry from "../models/ledgerEntry.js";
import jwt from "jsonwebtoken";
import handleResponse from "../utils/helper.js";
import { placeInTree, processBinaryCommission, creditWeeklyRewardIncome } from "../services/mlmService.js";
import {
    issueCustomerOtp,
    sanitizeCustomer,
    verifyCustomerOtpCode,
} from "../services/otpAuthService.js";
import {
    sendLoginOtpSchema,
    sendSignupOtpSchema,
    validateSchema,
    verifyOtpSchema,
} from "../validation/customerAuthValidation.js";

const generateToken = (customer) =>
    jwt.sign(
        { id: customer._id, role: "customer" },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || "30d" }
    );

/* ===============================
   SIGNUP – Send OTP
================================ */
export const signupCustomer = async (req, res) => {
    try {
        const payload = validateSchema(sendSignupOtpSchema, req.body || {});

        await issueCustomerOtp({
            name: payload.name,
            rawPhone: payload.phone,
            aadharNumber: payload.aadharNumber,
            flow: "signup",
            referralCode: payload.referralCode,
            ipAddress: req.ip,
        });

        return handleResponse(res, 200, "If the number is eligible, OTP has been sent");
    } catch (error) {
        // Unique index hit (e.g. two signups with the same Aadhar at the same moment)
        if (error?.code === 11000 && error?.keyPattern?.aadharNumber) {
            return handleResponse(res, 400, "This Aadhar number is already registered");
        }
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   LOGIN – Send OTP
================================ */
export const loginCustomer = async (req, res) => {
    try {
        const payload = validateSchema(sendLoginOtpSchema, req.body || {});

        await issueCustomerOtp({
            rawPhone: payload.phone,
            flow: "login",
            ipAddress: req.ip,
        });

        return handleResponse(res, 200, "If the number is eligible, OTP has been sent");
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   VERIFY OTP – Login / Signup
================================ */
export const verifyCustomerOTP = async (req, res) => {
    try {
        const payload = validateSchema(verifyOtpSchema, req.body || {});
        const customer = await verifyCustomerOtpCode({
            rawPhone: payload.phone,
            otp: payload.otp,
            ipAddress: req.ip,
        });
        const token = generateToken(customer);

        // Save FCM token if passed in login/signup request
        const fcmTokenInput = String(req.body.fcmToken || req.body.token || "").trim();
        const platformInput = String(req.body.platform || "web").trim().toLowerCase();
        if (fcmTokenInput) {
            const isWeb = platformInput === "web";
            const updateFields = isWeb ? { fcmTokenWeb: fcmTokenInput } : { fcmToken: fcmTokenInput };
            await Customer.findByIdAndUpdate(customer._id, { $set: updateFields });
            try {
                const PushToken = (await import("../modules/notifications/token.model.js")).default;
                await PushToken.findOneAndUpdate(
                    { token: fcmTokenInput },
                    {
                        $set: {
                            userId: customer._id,
                            role: "customer",
                            userModel: "User",
                            token: fcmTokenInput,
                            platform: ["web", "app", "ios", "android"].includes(platformInput) ? platformInput : (isWeb ? "web" : "app"),
                            isActive: true,
                            lastUsedAt: new Date(),
                        },
                    },
                    { upsert: true, new: true, setDefaultsOnInsert: true }
                );
            } catch (err) {
                console.warn("Failed to register PushToken in customer auth:", err.message);
            }
        }

        return handleResponse(
            res,
            200,
            "Login successful",
            {
                token,
                customer: sanitizeCustomer(customer),
            }
        );
    } catch (error) {
        return handleResponse(res, error.statusCode || 500, error.message);
    }
};

/* ===============================
   GET PROFILE
================================ */
export const getCustomerProfile = async (req, res) => {
    try {
        // Last week's MLM income, in case the Friday-night job has not run yet.
        await creditWeeklyRewardIncome({ userId: req.user.id }).catch((e) =>
            console.error("Weekly reward income failed:", e.message),
        );
        // Weekly fee, in case the Saturday-night job has not run.
        await (await import("../jobs/customerWeeklySubscriptionJob.js"))
            .renewCustomerWeeklySubscriptionIfDue(req.user.id)
            .catch((e) => console.error("Weekly subscription renewal failed:", e.message));
        const customer = await Customer.findById(req.user.id);
        if (!customer) {
            return handleResponse(res, 404, "Customer not found");
        }

        const mlmNode = await (await import("../models/mlmTree.js")).default.findOne({
            entityId: customer._id,
            entityType: "User",
        }).lean();

        const profileData = customer.toObject();
        profileData.mlmInfo = {
            totalEarning: mlmNode?.totalEarning || 0,
            weeklyAccumulatedIncome: mlmNode?.weeklyAccumulatedIncome || 0,
            leftBalance: mlmNode?.leftBalance || 0,
            rightBalance: mlmNode?.rightBalance || 0,
            position: mlmNode?.position || "none",
            level: mlmNode?.level || 0,
            hasTreeId: Boolean(mlmNode),
        };

        return handleResponse(res, 200, "Profile fetched successfully", profileData);
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   UPDATE PROFILE
================================ */
export const updateCustomerProfile = async (req, res) => {
    try {
        const { name, email, phone, bio, addresses } = req.body;

        const customer = await Customer.findById(req.user.id);
        if (!customer) {
            return handleResponse(res, 404, "Customer not found");
        }

        if (name) customer.name = name;
        if (email !== undefined) customer.email = email;
        if (bio !== undefined) customer.bio = bio;
        if (addresses) customer.addresses = addresses;

        if (phone && phone !== customer.phone) {
            const existingPhone = await Customer.findOne({ phone, _id: { $ne: req.user.id } });
            if (existingPhone) {
                return handleResponse(res, 400, "Phone number is already in use");
            }
            customer.phone = phone;
        }

        await customer.save();

        return handleResponse(res, 200, "Profile updated successfully", customer);
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   GET WALLET TRANSACTIONS
================================ */
const CREDIT_TX_TYPES = new Set(["Refund", "Wallet Refund", "Bonus", "Incentive", "Wallet Recharge", "Wallet Deposit"]);

function resolveOrderChannel(order, fallbackMeta) {
    const bt = order?.businessType || order?.seller?.businessType || fallbackMeta?.businessType;
    if (bt === "ecommerce") return "ecom";
    if (bt === "quick_commerce") return "quick";
    return null;
}

export const getCustomerTransactions = async (req, res) => {
    try {
        const customerId = req.user.id;
        const { page = 1, limit = 50 } = req.query;
        const pageNum = Math.max(1, parseInt(page, 10) || 1);
        const perPage = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
        const skip = (pageNum - 1) * perPage;
        const fetchLimit = Math.min(200, skip + perPage);

        const [transactions, ledgerEntries] = await Promise.all([
            Transaction.find({ user: customerId, userModel: "User" })
                .sort({ createdAt: -1 })
                .limit(fetchLimit)
                .populate({
                    path: "order",
                    select: "orderId businessType seller checkoutGroupId",
                    populate: { path: "seller", select: "shopName businessType" },
                })
                .lean(),
            LedgerEntry.find({
                actorType: "CUSTOMER",
                actorId: customerId,
                status: "COMPLETED",
                type: { $in: ["WALLET_PAYMENT", "WALLET_REFUND", "REFUND"] },
                reference: { $not: /^WLT-SEED-/ },
            })
                .sort({ createdAt: -1 })
                .limit(fetchLimit)
                .populate({
                    path: "orderId",
                    select: "orderId businessType seller checkoutGroupId",
                    populate: { path: "seller", select: "shopName businessType" },
                })
                .lean(),
        ]);

        const checkoutIds = [
            ...new Set(
                transactions
                    .map((t) => t.meta?.checkoutGroupId)
                    .concat(ledgerEntries.map((l) => l.metadata?.checkoutGroupId))
                    .filter(Boolean),
            ),
        ];

        const checkoutChannelMap = new Map();
        if (checkoutIds.length > 0) {
            const groupedOrders = await Order.find({
                customer: customerId,
                checkoutGroupId: { $in: checkoutIds },
            })
                .select("checkoutGroupId businessType seller")
                .populate("seller", "businessType")
                .lean();
            for (const o of groupedOrders) {
                const ch = resolveOrderChannel(o);
                if (!ch) continue;
                const prev = checkoutChannelMap.get(o.checkoutGroupId);
                checkoutChannelMap.set(o.checkoutGroupId, prev && prev !== ch ? null : ch);
            }
        }

        const seenRefs = new Set();
        const combined = transactions.map((t) => {
            if (t.reference) seenRefs.add(t.reference);
            const isCredit =
                t.type === "Wallet Transfer"
                    ? t.meta?.direction === "in" || Number(t.amount) > 0
                    : CREDIT_TX_TYPES.has(t.type) || Number(t.amount) > 0;
            const channel =
                resolveOrderChannel(t.order, t.meta) ??
                (t.meta?.checkoutGroupId ? checkoutChannelMap.get(t.meta.checkoutGroupId) ?? null : null);
            return {
                _id: String(t._id),
                type: isCredit ? "credit" : "debit",
                txType: t.type,
                title: t.type === "Refund" ? "Refund" : t.type,
                amount: Math.abs(Number(t.amount) || 0),
                date: t.createdAt,
                reference: t.reference,
                orderId: t.order?.orderId,
                checkoutGroupId: t.meta?.checkoutGroupId || t.order?.checkoutGroupId,
                channel,
            };
        });

        for (const l of ledgerEntries) {
            if (l.reference && seenRefs.has(l.reference)) continue;
            const isCredit = l.direction === "CREDIT" || l.type === "WALLET_REFUND" || l.type === "REFUND";
            const channel =
                resolveOrderChannel(l.orderId, l.metadata) ??
                (l.metadata?.checkoutGroupId ? checkoutChannelMap.get(l.metadata.checkoutGroupId) ?? null : null);
            combined.push({
                _id: `ledger-${l._id}`,
                type: isCredit ? "credit" : "debit",
                txType: l.type,
                title: l.type === "WALLET_REFUND" || l.type === "REFUND" ? "Wallet Refund" : "Wallet Payment",
                amount: Math.abs(Number(l.amount) || 0),
                date: l.createdAt,
                reference: l.reference,
                orderId: l.orderId?.orderId,
                checkoutGroupId: l.metadata?.checkoutGroupId || l.orderId?.checkoutGroupId,
                channel,
            });
        }

        combined.sort((a, b) => new Date(b.date) - new Date(a.date));
        const total = combined.length;
        const items = combined.slice(skip, skip + perPage);

        return handleResponse(res, 200, "Transactions fetched", {
            items,
            total,
            page: pageNum,
            totalPages: Math.ceil(total / perPage) || 1,
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   DELETE ACCOUNT
================================ */
export const deleteCustomerAccount = async (req, res) => {
    try {
        const customer = await Customer.findById(req.user.id);
        if (!customer) {
            return handleResponse(res, 404, "Customer not found");
        }

        customer.isActive = false;
        await customer.save();

        return handleResponse(res, 200, "Account deleted successfully");
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   WEEKLY SUBSCRIPTION (Saturday-to-Saturday)
================================ */

/**
 * Weekly subscription cutoff: Saturday night 12:00 (the moment Saturday ends, i.e. Sunday 00:00),
 * always in India time, whatever the server's own timezone is.
 */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
export const calculateNextSaturdayMidnight = (now = new Date()) => {
    const ist = new Date(now.getTime() + IST_OFFSET_MS);
    const daysUntilSunday = 7 - ist.getUTCDay(); // Sunday → 7, Saturday → 1
    return new Date(
        Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + daysUntilSunday) - IST_OFFSET_MS,
    );
};

export const createCustomerSubscriptionOrder = async (req, res) => {
    try {
        const { phone } = req.body;
        const targetPhone = phone || req.user?.phone;

        const setting = await Setting.findOne().lean();
        const feeAmount = Number(setting?.userWeeklySubscriptionFee ?? 50);

        if (feeAmount <= 0) {
            return handleResponse(res, 200, "Subscription fee is 0, payment not required", {
                exempt: true,
                amount: 0,
            });
        }

        const { RazorpayAdapter } = await import("../services/payment/providers/razorpay.adapter.js");
        const adapter = new RazorpayAdapter();
        const merchantOrderId = `CSUB_${Date.now()}_${Math.random().toString(36).substring(2, 7).toUpperCase()}`;

        const result = await adapter.initiatePayment({
            merchantOrderId,
            amountPaise: Math.round(feeAmount * 100),
            redirectUrl: "",
        });

        return handleResponse(res, 200, "Subscription order created", {
            razorpayOrderId: result.gatewayResponse?.razorpayOrderId,
            amount: feeAmount,
            currency: "INR",
            keyId: process.env.RAZORPAY_KEY_ID,
            merchantOrderId,
            targetPhone,
            nextSaturdayCutoff: calculateNextSaturdayMidnight(),
        });
    } catch (error) {
        console.error("Failed to create customer subscription order:", error);
        return handleResponse(res, 500, error.message || "Failed to initialize payment");
    }
};

export const verifyCustomerSubscriptionPayment = async (req, res) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature, phone, customerId, aadharNumber } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return handleResponse(res, 400, "Payment verification parameters missing");
        }

        // Aadhar is now collected (and uniqueness-checked) at signup. If it is still sent here, validate it.
        const normalizedAadharNumber = String(aadharNumber || "").replace(/\s/g, "");
        if (normalizedAadharNumber) {
            if (!/^\d{12}$/.test(normalizedAadharNumber)) {
                return handleResponse(res, 400, "Aadhar number must be 12 digits");
            }

            const existingAadhar = await Customer.findOne({
                aadharNumber: normalizedAadharNumber,
                ...(customerId ? { _id: { $ne: customerId } } : {}),
            }).lean();
            if (existingAadhar) {
                return handleResponse(res, 400, "This Aadhar number is already registered");
            }
        }

        const crypto = (await import("crypto")).default;
        const keySecret = process.env.RAZORPAY_KEY_SECRET;

        if (!keySecret) {
            return handleResponse(res, 500, "Payment gateway secret not configured");
        }

        const expectedSignature = crypto
            .createHmac("sha256", keySecret)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest("hex");

        if (expectedSignature !== razorpay_signature) {
            return handleResponse(res, 400, "Invalid payment signature");
        }

        const setting = await Setting.findOne().lean();
        const feeAmount = Number(setting?.userWeeklySubscriptionFee ?? 50);
        const expiresAt = calculateNextSaturdayMidnight();

        // Update customer in database if customerId or phone is provided or authenticated
        const resolvedId = customerId || req.user?.id;
        let customer = null;
        if (resolvedId) {
            customer = await Customer.findById(resolvedId);
        } else if (phone) {
            const { normalizePhoneNumber } = await import("../utils/phone.js");
            const cleanPhone = normalizePhoneNumber(phone);
            customer = await Customer.findOne({
                $or: [
                    { phone: cleanPhone },
                    { phone: `+91${cleanPhone.replace(/^\+91/, '')}` },
                    { phone: cleanPhone.replace(/^\+91/, '') }
                ]
            });
        }

        // Same Razorpay payment must not activate/renew twice.
        const paymentAlreadyUsed = await Customer.findOne({
            "weeklySubscription.razorpayPaymentId": razorpay_payment_id,
        }).select("_id").lean();
        if (paymentAlreadyUsed) {
            if (customer && String(paymentAlreadyUsed._id) === String(customer._id)) {
                return handleResponse(res, 200, "Subscription already activated for this payment", {
                    customer: sanitizeCustomer(customer),
                });
            }
            return handleResponse(res, 400, "This payment has already been used");
        }

        if (customer) {
            if (normalizedAadharNumber && !customer.aadharNumber) {
                customer.aadharNumber = normalizedAadharNumber;
            }
            customer.weeklySubscription = {
                status: "active",
                amount: feeAmount,
                paidAt: new Date(),
                expiresAt,
                razorpayOrderId: razorpay_order_id,
                razorpayPaymentId: razorpay_payment_id,
                lastNotificationSentAt: null,
            };
            await customer.save();

            // Trigger MLM Placement & Commission for Customer Weekly Subscription
            try {
                await placeInTree({
                    entityId: customer._id,
                    entityType: "User",
                    sponsorId: customer.referralCode || null,
                });
                await processBinaryCommission({
                    entityId: customer._id,
                    entityType: "User",
                    source: "User Weekly Subscription",
                    amount: feeAmount,
                    remarks: `Customer ${customer.phone} Weekly Subscription Payment ₹${feeAmount}`,
                });
            } catch (mlmErr) {
                console.error("Failed to process MLM for customer subscription:", mlmErr);
            }
        }

        const paymentToken = jwt.sign(
            {
                paid: true,
                razorpayOrderId: razorpay_order_id,
                razorpayPaymentId: razorpay_payment_id,
                amount: feeAmount,
                expiresAt,
                type: "customer_weekly_subscription",
            },
            process.env.JWT_SECRET,
            { expiresIn: "7d" }
        );

        return handleResponse(res, 200, "Weekly subscription verified successfully", {
            verified: true,
            paymentToken,
            razorpayOrderId: razorpay_order_id,
            razorpayPaymentId: razorpay_payment_id,
            expiresAt,
            amount: feeAmount,
            customer: customer ? sanitizeCustomer(customer) : null,
        });
    } catch (error) {
        console.error("Subscription payment verification failed:", error);
        return handleResponse(res, 500, error.message || "Payment verification failed");
    }
};

export const getCustomerSubscriptionStatus = async (req, res) => {
    try {
        const customer = await Customer.findById(req.user.id);
        if (!customer) {
            return handleResponse(res, 404, "Customer not found");
        }

        const setting = await Setting.findOne().lean();
        const currentFee = Number(setting?.userWeeklySubscriptionFee ?? 50);

        const now = new Date();
        const sub = customer.weeklySubscription || { status: "none" };
        const isExpired = sub.expiresAt && new Date(sub.expiresAt) < now;

        return handleResponse(res, 200, "Subscription status fetched", {
            status: isExpired ? "expired" : (sub.status || "none"),
            amount: sub.amount || currentFee,
            currentFee,
            expiresAt: sub.expiresAt,
            paidAt: sub.paidAt,
            nextSaturdayCutoff: calculateNextSaturdayMidnight(),
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   WEEKLY SUBSCRIPTION – PAY FROM WALLET
   Customer already has a wallet: pay the weekly fee from it. The wallet is
   debited the same way checkout does it, and the MLM step afterwards is the
   exact same call as the Razorpay path (no MLM change).
   Used by the "Pay from Wallet" button, by an approved Add Money request and by
   the weekly Saturday-night job. Throws an error with statusCode when not charged.
================================ */
export const chargeWeeklySubscriptionFromWallet = async (customerId) => {
    const mongoose = (await import("mongoose")).default;
    const session = await mongoose.startSession();
    try {
        const setting = await Setting.findOne().lean();
        const feeAmount = Number(setting?.userWeeklySubscriptionFee ?? 50);
        if (feeAmount <= 0) {
            return { exempt: true, amount: 0 };
        }

        const existing = await Customer.findById(customerId).select("weeklySubscription walletBalance").lean();
        if (!existing) throw Object.assign(new Error("Customer not found"), { statusCode: 404 });

        const now = new Date();
        const sub = existing.weeklySubscription || {};
        // Paid until expiresAt, whatever the status label says: never charge the same week twice.
        if (sub.expiresAt && new Date(sub.expiresAt) > now) {
            throw Object.assign(
                new Error(`Your weekly subscription is already active until ${new Date(sub.expiresAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`),
                { statusCode: 409 },
            );
        }

        const expiresAt = calculateNextSaturdayMidnight();
        // One wallet charge per subscription week.
        const reference = `WLT-SUB-${customerId}-${expiresAt.getTime()}`;
        // The last payment was not from the wallet (Razorpay): keep its amount here, or this renewal would erase it.
        const previousInWallet = !sub.paidAt || await Transaction.exists({
            user: customerId,
            "meta.purpose": "weekly_subscription",
            createdAt: { $gte: new Date(new Date(sub.paidAt).getTime() - 60000) },
        });
        const previousFee = previousInWallet ? 0 : Number(sub.amount || 0);

        const { isWalletRedemptionReducesPayableEnabled, OWNER_TYPE, LEDGER_TRANSACTION_TYPE } = await import("../constants/finance.js");
        const { debitWallet, getOrCreateWallet, creditWallet } = await import("../services/finance/walletService.js");
        const LedgerEntry = (await import("../models/ledgerEntry.js")).default;

        await session.withTransaction(async () => {
            // Legacy Transaction row FIRST: its unique reference stops a second charge
            // for the same week before any money moves.
            await Transaction.create([{
                user: customerId,
                userModel: "User",
                type: "Wallet Payment",
                amount: -feeAmount,
                status: "Settled",
                reference,
                meta: { purpose: "weekly_subscription", expiresAt, ...(previousFee > 0 ? { previousFee } : {}) },
            }], { session });

            if (isWalletRedemptionReducesPayableEnabled()) {
                // Same as checkout: canonical wallet (seeded from the legacy balance once).
                const seedKey = `WLT-SEED-${String(customerId)}`;
                const seeded = await LedgerEntry.findOne({ idempotencyKey: seedKey }, { _id: 1 }, { session });
                if (!seeded) {
                    const wallet = await getOrCreateWallet(OWNER_TYPE.CUSTOMER, customerId, { session });
                    const gap = Math.round(((Number(existing.walletBalance) || 0) - (Number(wallet.availableBalance) || 0)) * 100) / 100;
                    if (gap > 0) {
                        await creditWallet({
                            ownerType: OWNER_TYPE.CUSTOMER,
                            ownerId: customerId,
                            amount: gap,
                            bucket: "available",
                            session,
                            ledgerType: LEDGER_TRANSACTION_TYPE.ADJUSTMENT || undefined,
                            ledgerReference: seedKey,
                            ledgerDescription: "Seed canonical wallet from legacy balance",
                            idempotencyKey: seedKey,
                            syncUserWalletBalance: false,
                        });
                    }
                }
                await debitWallet({
                    ownerType: OWNER_TYPE.CUSTOMER,
                    ownerId: customerId,
                    amount: feeAmount,
                    bucket: "available",
                    session,
                    ledgerType: LEDGER_TRANSACTION_TYPE.WALLET_PAYMENT,
                    ledgerReference: reference,
                    ledgerDescription: "Weekly subscription paid from wallet",
                    idempotencyKey: reference,
                    metadata: { purpose: "weekly_subscription" },
                });
            } else {
                // Same as checkout (legacy): customer's walletBalance, atomic and never below 0.
                const debited = await Customer.findOneAndUpdate(
                    { _id: customerId, walletBalance: { $gte: feeAmount } },
                    { $inc: { walletBalance: -feeAmount } },
                    { new: true, session },
                );
                if (!debited) {
                    const err = new Error("Insufficient balance");
                    err.statusCode = 400;
                    throw err;
                }
            }

            await Customer.updateOne(
                { _id: customerId },
                {
                    $set: {
                        weeklySubscription: {
                            status: "active",
                            amount: feeAmount,
                            paidAt: now,
                            expiresAt,
                            lastNotificationSentAt: null,
                        },
                    },
                },
                { session },
            );
        });

        const customer = await Customer.findById(customerId);

        // MLM: exactly the same calls as the Razorpay subscription path.
        try {
            await placeInTree({
                entityId: customer._id,
                entityType: "User",
                sponsorId: customer.referralCode || null,
            });
            await processBinaryCommission({
                entityId: customer._id,
                entityType: "User",
                source: "User Weekly Subscription",
                amount: feeAmount,
                remarks: `Customer ${customer.phone} Weekly Subscription Payment ₹${feeAmount}`,
            });
        } catch (mlmErr) {
            console.error("Failed to process MLM for customer subscription:", mlmErr);
        }

        return { expiresAt, amount: feeAmount, customer };
    } catch (error) {
        if (error?.code === 11000) {
            throw Object.assign(new Error("This week's subscription is already paid. Please refresh."), { statusCode: 409 });
        }
        if (error?.statusCode === 400 || /insufficient/i.test(error?.message || "")) {
            throw Object.assign(new Error("Not enough wallet balance to pay the weekly subscription."), { statusCode: 400 });
        }
        throw error;
    } finally {
        session.endSession();
    }
};

export const payCustomerSubscriptionFromWallet = async (req, res) => {
    try {
        const result = await chargeWeeklySubscriptionFromWallet(req.user.id);
        if (result.exempt) {
            return handleResponse(res, 200, "Subscription fee is 0, payment not required", result);
        }
        return handleResponse(res, 200, "Weekly subscription paid from wallet", {
            ...result,
            customer: sanitizeCustomer(result.customer),
        });
    } catch (error) {
        if (error?.statusCode) return handleResponse(res, error.statusCode, error.message);
        console.error("Pay subscription from wallet failed:", error);
        return handleResponse(res, 500, error.message || "Failed to pay subscription from wallet");
    }
};

/* ===============================
   CUSTOMER WITHDRAWAL (Bank Transfer / Wallet to Wallet / Quick Transfer)
   Same rules as seller/delivery withdrawals: deductions from Settings via
   computeWithdrawalCharges; the full amount is held from the wallet now and
   given back if admin rejects the request.
================================ */
// Withdrawal = Bank Transfer / Quick Transfer (with deductions). Wallet to Wallet is a separate, free transfer to another user.
const CUSTOMER_WITHDRAWAL_TYPES = ["bank_transfer", "quick_transfer"];

export const requestCustomerWithdrawal = async (req, res) => {
    const mongoose = (await import("mongoose")).default;
    const session = await mongoose.startSession();
    try {
        const customerId = req.user.id;
        const amount = Math.round(Number(req.body?.amount) * 100) / 100;
        if (!Number.isFinite(amount) || amount <= 0) {
            return handleResponse(res, 400, "Please enter a valid amount");
        }
        if (req.body?.transferType === "wallet_to_wallet") {
            return handleResponse(res, 400, "Use 'Transfer' to send money to another user's wallet (no charges).");
        }
        const transferType = CUSTOMER_WITHDRAWAL_TYPES.includes(req.body?.transferType) ? req.body.transferType : "bank_transfer";

        // Where admin should send the money: bank account or UPI ID.
        const d = req.body?.payoutDetails || {};
        const payoutDetails = {
            accountHolderName: String(d.accountHolderName || "").trim().slice(0, 80),
            accountNumber: String(d.accountNumber || "").replace(/\s/g, ""),
            ifsc: String(d.ifsc || "").trim().toUpperCase(),
            upiId: String(d.upiId || "").trim(),
        };
        const hasBank = payoutDetails.accountHolderName.length >= 2 && /^\d{6,18}$/.test(payoutDetails.accountNumber) && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(payoutDetails.ifsc);
        const hasUpi = /^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(payoutDetails.upiId);
        if (!hasBank && !hasUpi) {
            return handleResponse(res, 400, "Please enter valid bank details (name, account number, IFSC) or a UPI ID");
        }

        // Main wallet (deposits): no deduction. Reward wallet (MLM income): TDS / service / admin charges.
        const walletType = req.body?.walletType === "reward" ? "reward" : "main";
        const existing = await Customer.findById(customerId).select("walletBalance rewardWalletBalance").lean();
        if (!existing) return handleResponse(res, 404, "Customer not found");
        const available = Number((walletType === "reward" ? existing.rewardWalletBalance : existing.walletBalance) || 0);
        if (amount > available) {
            return handleResponse(res, 400, `Insufficient balance. Available: ₹${Math.floor(available * 100) / 100}`);
        }

        const { computeWithdrawalCharges } = await import("../services/admin/walletAdminService.js");
        const charges = await computeWithdrawalCharges(amount, transferType, { standardCharges: walletType === "reward" });
        const reference = `CWDR-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

        let withdrawal;
        await session.withTransaction(async () => {
            [withdrawal] = await Transaction.create([{
                user: customerId,
                userModel: "User",
                type: "Withdrawal",
                amount: -Math.abs(amount),
                status: "Pending",
                reference,
                meta: { transferType, walletType, withdrawalCharges: charges, payoutDetails },
            }], { session });
            if (walletType === "reward") {
                await debitCustomerRewardWallet({ customerId, amount, session });
            } else {
                await debitCustomerWalletForWithdrawal({ customerId, amount, reference, existing, session });
            }
        });

        return handleResponse(res, 201, "Withdrawal request submitted successfully", withdrawal);
    } catch (error) {
        if (error?.statusCode === 400 || /insufficient/i.test(error?.message || "")) {
            return handleResponse(res, 400, "Insufficient wallet balance");
        }
        console.error("Customer withdrawal request failed:", error);
        return handleResponse(res, 500, error.message || "Failed to submit withdrawal request");
    } finally {
        session.endSession();
    }
};

export const getCustomerWithdrawals = async (req, res) => {
    try {
        const items = await Transaction.find({ user: req.user.id, userModel: "User", type: "Withdrawal" })
            .sort({ createdAt: -1 })
            .limit(50)
            .lean();
        return handleResponse(res, 200, "Withdrawals fetched", items);
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* Wallet hold for a withdrawal — same two paths as checkout (canonical wallet when the flag is on, legacy walletBalance otherwise). */
async function debitCustomerWalletForWithdrawal({ customerId, amount, reference, existing, session, description = "Withdrawal request (amount held)" }) {
    const { isWalletRedemptionReducesPayableEnabled, OWNER_TYPE, LEDGER_TRANSACTION_TYPE } = await import("../constants/finance.js");
    if (isWalletRedemptionReducesPayableEnabled()) {
        const { debitWallet, getOrCreateWallet, creditWallet } = await import("../services/finance/walletService.js");
        const LedgerEntry = (await import("../models/ledgerEntry.js")).default;
        const seedKey = `WLT-SEED-${String(customerId)}`;
        const seeded = await LedgerEntry.findOne({ idempotencyKey: seedKey }, { _id: 1 }, { session });
        if (!seeded) {
            const wallet = await getOrCreateWallet(OWNER_TYPE.CUSTOMER, customerId, { session });
            const gap = Math.round(((Number(existing?.walletBalance) || 0) - (Number(wallet.availableBalance) || 0)) * 100) / 100;
            if (gap > 0) {
                await creditWallet({
                    ownerType: OWNER_TYPE.CUSTOMER,
                    ownerId: customerId,
                    amount: gap,
                    bucket: "available",
                    session,
                    ledgerType: LEDGER_TRANSACTION_TYPE.ADJUSTMENT,
                    ledgerReference: seedKey,
                    ledgerDescription: "Seed canonical wallet from legacy balance",
                    idempotencyKey: seedKey,
                    syncUserWalletBalance: false,
                });
            }
        }
        await debitWallet({
            ownerType: OWNER_TYPE.CUSTOMER,
            ownerId: customerId,
            amount,
            bucket: "available",
            session,
            ledgerType: LEDGER_TRANSACTION_TYPE.WALLET_PAYMENT,
            ledgerReference: reference,
            ledgerDescription: description,
            idempotencyKey: reference,
            metadata: { purpose: "customer_withdrawal" },
        });
        return;
    }
    const debited = await Customer.findOneAndUpdate(
        { _id: customerId, walletBalance: { $gte: amount } },
        { $inc: { walletBalance: -amount } },
        { new: true, session },
    );
    if (!debited) {
        const err = new Error("Insufficient balance");
        err.statusCode = 400;
        throw err;
    }
}

/* Reward wallet (MLM income) debit: atomic, never below 0. */
async function debitCustomerRewardWallet({ customerId, amount, session }) {
    const debited = await Customer.findOneAndUpdate(
        { _id: customerId, rewardWalletBalance: { $gte: amount } },
        { $inc: { rewardWalletBalance: -amount } },
        { new: true, session },
    );
    if (!debited) {
        const err = new Error("Insufficient balance");
        err.statusCode = 400;
        throw err;
    }
}

/* ===============================
   WALLET TO WALLET TRANSFER (client: option 2)
   The MLM income that came into the wallet can be sent to another user's app
   wallet. No deduction here — deductions apply only on withdrawal (Bank /
   Quick Transfer). Transferable = MLM income received − already sent, never
   more than the wallet balance.
================================ */
async function findCustomerByPhone(rawPhone) {
    const digits = String(rawPhone || "").replace(/\D/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) return null;
    return Customer.findOne({
        $or: [{ phone: digits }, { phone: `+91${digits}` }, { phone: `91${digits}` }],
    }).select("name phone isActive walletBalance");
}

const maskName = (name) => {
    const parts = String(name || "User").trim().split(/\s+/);
    return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1].charAt(0)}.` : parts[0];
};

async function getTransferableMlmIncome(customerId) {
    const mongoose = (await import("mongoose")).default;
    const oid = new mongoose.Types.ObjectId(String(customerId));
    const [earned, sent, me] = await Promise.all([
        Transaction.aggregate([
            { $match: { user: oid, userModel: "User", type: "Bonus" } },
            { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
        Transaction.aggregate([
            { $match: { user: oid, userModel: "User", type: "Wallet Transfer", "meta.direction": "out", status: "Settled" } },
            { $group: { _id: null, total: { $sum: { $abs: "$amount" } } } },
        ]),
        Customer.findById(customerId).select("rewardWalletBalance").lean(),
    ]);
    const r4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;
    const mlmIncome = r4(earned[0]?.total);
    const transferredOut = r4(sent[0]?.total);
    // MLM income is in the reward wallet, so transfers go out of (and into) the reward wallet.
    const walletBalance = r4(me?.rewardWalletBalance);
    const transferable = r4(Math.max(0, Math.min(walletBalance, mlmIncome - transferredOut)));
    return { mlmIncome, transferredOut, walletBalance, transferable };
}

export const getWalletTransferSummary = async (req, res) => {
    try {
        const summary = await getTransferableMlmIncome(req.user.id);
        const items = await Transaction.find({ user: req.user.id, userModel: "User", type: "Wallet Transfer" })
            .sort({ createdAt: -1 })
            .limit(30)
            .lean();
        return handleResponse(res, 200, "Wallet transfer summary fetched", {
            ...summary,
            items: items.map((t) => ({
                id: String(t._id),
                direction: t.meta?.direction,
                amount: Math.abs(t.amount),
                otherName: t.meta?.otherName || "",
                otherPhone: t.meta?.otherPhone || "",
                createdAt: t.createdAt,
            })),
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   UPGRADE INCOME (not a wallet): the user's real-time MLM pool income — the same
   "Total Payout" the admin sees on MLM Pool Management, from the same calculation.
================================ */
export const getCustomerUpgradeIncome = async (req, res) => {
    try {
        const { getPoolAndSectionsOverview, getRewardIncomeStatus } = await import("../services/mlmService.js");
        const overview = await getPoolAndSectionsOverview();
        const items = overview?.sectionA?.items || [];
        const me = items.find((n) => String(n.entityId?._id || n.entityId) === String(req.user.id));
        const upgradeIncome = Number(me?.totalPayout || 0);
        const customer = await Customer.findById(req.user.id).select("_id").lean();
        const reward = customer ? await getRewardIncomeStatus(customer._id) : { received: 0, pending: 0 };
        return handleResponse(res, 200, "Upgrade income fetched", {
            upgradeIncome,
            rewardReceived: reward.received, // total received so far
            weeklyIncome: Math.round((upgradeIncome + reward.pending) * 10000) / 10000, // goes to the reward wallet on Friday night 12:00
            downlineGeneratedIds: Number(me?.downlineGeneratedIds || 0),
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

export const findWalletTransferRecipient = async (req, res) => {
    try {
        const target = await findCustomerByPhone(req.query?.phone);
        if (!target || target.isActive === false) return handleResponse(res, 404, "No user found with this mobile number");
        if (String(target._id) === String(req.user.id)) return handleResponse(res, 400, "You cannot transfer to your own wallet");
        return handleResponse(res, 200, "Recipient found", { name: maskName(target.name), phone: `XXXXXX${String(target.phone).slice(-4)}` });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

export const transferWalletToWallet = async (req, res) => {
    const mongoose = (await import("mongoose")).default;
    const session = await mongoose.startSession();
    try {
        const senderId = req.user.id;
        const amount = Math.round(Number(req.body?.amount) * 100) / 100;
        if (!Number.isFinite(amount) || amount <= 0) return handleResponse(res, 400, "Please enter a valid amount");

        const target = await findCustomerByPhone(req.body?.toPhone);
        if (!target || target.isActive === false) return handleResponse(res, 404, "No user found with this mobile number");
        if (String(target._id) === String(senderId)) return handleResponse(res, 400, "You cannot transfer to your own wallet");

        const summary = await getTransferableMlmIncome(senderId);
        if (amount > summary.transferable) {
            return handleResponse(res, 400, `You can transfer only your Reward income. Available to transfer: ₹${summary.transferable}`);
        }

        const sender = await Customer.findById(senderId).select("name phone walletBalance").lean();
        const ts = Date.now();
        const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
        const refOut = `WTR-${ts}-${rand}-OUT`;
        const refIn = `WTR-${ts}-${rand}-IN`;

        await session.withTransaction(async () => {
            await Transaction.create([
                {
                    user: senderId,
                    userModel: "User",
                    type: "Wallet Transfer",
                    amount: -amount,
                    status: "Settled",
                    reference: refOut,
                    meta: { direction: "out", source: "mlm_income", otherCustomer: target._id, otherName: maskName(target.name), otherPhone: `XXXXXX${String(target.phone).slice(-4)}`, pairReference: refIn },
                },
                {
                    user: target._id,
                    userModel: "User",
                    type: "Wallet Transfer",
                    amount,
                    status: "Settled",
                    reference: refIn,
                    meta: { direction: "in", source: "mlm_income", otherCustomer: senderId, otherName: maskName(sender?.name), otherPhone: `XXXXXX${String(sender?.phone || "").slice(-4)}`, pairReference: refOut },
                },
            ], { session, ordered: true });

            // Reward wallet → reward wallet (MLM income keeps its withdrawal charges).
            await debitCustomerRewardWallet({ customerId: senderId, amount, session });
            await Customer.updateOne({ _id: target._id }, { $inc: { rewardWalletBalance: amount } }, { session });
        });

        const after = await getTransferableMlmIncome(senderId);
        return handleResponse(res, 200, `₹${amount} sent to ${maskName(target.name)}`, after);
    } catch (error) {
        if (error?.statusCode === 400 || /insufficient/i.test(error?.message || "")) {
            return handleResponse(res, 400, "Insufficient wallet balance");
        }
        console.error("Wallet transfer failed:", error);
        return handleResponse(res, 500, error.message || "Wallet transfer failed");
    } finally {
        session.endSession();
    }
};

/* Credit a customer's wallet — same two paths as checkout (canonical wallet when the flag is on, legacy walletBalance otherwise). */
export async function creditCustomerWallet({ customerId, amount, reference, existing, session, description }) {
    const { isWalletRedemptionReducesPayableEnabled, OWNER_TYPE, LEDGER_TRANSACTION_TYPE } = await import("../constants/finance.js");
    if (isWalletRedemptionReducesPayableEnabled()) {
        const { getOrCreateWallet, creditWallet } = await import("../services/finance/walletService.js");
        const LedgerEntry = (await import("../models/ledgerEntry.js")).default;
        const seedKey = `WLT-SEED-${String(customerId)}`;
        const seeded = await LedgerEntry.findOne({ idempotencyKey: seedKey }, { _id: 1 }, { session });
        if (!seeded) {
            const wallet = await getOrCreateWallet(OWNER_TYPE.CUSTOMER, customerId, { session });
            const gap = Math.round(((Number(existing?.walletBalance) || 0) - (Number(wallet.availableBalance) || 0)) * 100) / 100;
            if (gap > 0) {
                await creditWallet({
                    ownerType: OWNER_TYPE.CUSTOMER, ownerId: customerId, amount: gap, bucket: "available", session,
                    ledgerType: LEDGER_TRANSACTION_TYPE.ADJUSTMENT, ledgerReference: seedKey,
                    ledgerDescription: "Seed canonical wallet from legacy balance", idempotencyKey: seedKey, syncUserWalletBalance: false,
                });
            }
        }
        await creditWallet({
            ownerType: OWNER_TYPE.CUSTOMER, ownerId: customerId, amount, bucket: "available", session,
            ledgerType: LEDGER_TRANSACTION_TYPE.ADJUSTMENT, ledgerReference: reference,
            ledgerDescription: description || "Wallet credit", idempotencyKey: reference,
        });
        return;
    }
    await Customer.updateOne({ _id: customerId }, { $inc: { walletBalance: amount } }, { session });
}
