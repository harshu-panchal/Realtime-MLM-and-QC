import mongoose from "mongoose";
import { normalizePhoneNumber } from "../utils/phone.js";

const addressSchema = new mongoose.Schema({
    label: {
        type: String,
        enum: ["home", "work", "other"],
        default: "home",
    },
    fullAddress: {
        type: String,
        required: true,
    },
    formattedAddress: String,
    placeId: String,
    landmark: String,
    city: String,
    state: String,
    pincode: String,
    location: {
        lat: Number,
        lng: Number,
    },
});

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            trim: true,
        },

        email: {
            type: String,
            lowercase: true,
            unique: true,
            sparse: true, // phone login users ke liye
        },

        bio: {
            type: String,
            trim: true,
        },

        phone: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },

        // The number that last passed an OTP login. `phone` can be edited without one.
        verifiedPhone: {
            type: String,
            select: false,
            index: true,
        },

        aadharNumber: {
            type: String,
            unique: true,
            sparse: true,
            match: /^\d{12}$/,
            trim: true,
        },

        password: {
            type: String,
            select: false, // response me password na aaye
        },

        role: {
            type: String,
            enum: ["user", "admin", "delivery", "seller"],
            default: "user",
        },

        isVerified: {
            type: Boolean,
            default: false,
        },

        otp: {
            type: String,
            select: false,
        },

        otpExpiry: {
            type: Date,
            select: false,
        },

        otpHash: {
            type: String,
            select: false,
        },

        otpExpiresAt: {
            type: Date,
            select: false,
        },

        otpFailedAttempts: {
            type: Number,
            default: 0,
            select: false,
        },

        otpLockedUntil: {
            type: Date,
            select: false,
        },

        otpLastSentAt: {
            type: Date,
            select: false,
        },

        otpSessionVersion: {
            type: Number,
            default: 0,
            select: false,
        },

        addresses: [addressSchema],

        /**
         * @deprecated Phase 4 (P4-7). Use the canonical
         * `Wallet({ownerType:"CUSTOMER", ownerId:<userId>}).availableBalance`
         * via `walletService.getCustomerBalance(userId)` instead.
         *
         * This field remains as a denormalised read-cache for
         * frontend backwards compatibility. Every Wallet credit / debit
         * for a customer now $inc's this field in the same Mongo session
         * (Phase 4 P4-3) so the two stay aligned. Will be removed in
         * Phase 7 after every read site has migrated.
         */
        walletBalance: {
            type: Number,
            default: 0,
        },

        // Reward wallet: MLM income. Usable at checkout; withdrawal has the TDS / service / admin charges.
        rewardWalletBalance: {
            type: Number,
            default: 0,
        },
        // Income recorded before the weekly payout: added to the reward wallet with the next one.
        pendingRewardIncome: {
            type: Number,
            default: 0,
        },
        rewardPaidWeek: Date, // week (from Friday night 12:00 IST) of the last reward payout

        isActive: {
            type: Boolean,
            default: true,
        },
        // Suspended by admin (same as sellers): no login or app use until the admin revokes it.
        isSuspended: {
            type: Boolean,
            default: false,
        },
        suspensionReason: String,
        suspendedAt: Date,
        // MLM income capping of this user (set by admin). Empty → the common capping from settings.
        dailyCommissionCap: {
            type: Number,
            default: null,
        },

        referredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Employee",
            default: null,
        },

        lastLogin: Date,
        fcmToken: {
            type: String,
            default: null,
            trim: true,
        },
        fcmTokenWeb: {
            type: String,
            default: null,
            trim: true,
        },
        weeklySubscription: {
            status: {
                type: String,
                enum: ["none", "active", "due", "expired"],
                default: "none",
            },
            amount: {
                type: Number,
                default: 0,
            },
            paidAt: Date,
            expiresAt: Date, // Saturday night 12:00 (Sunday 00:00 IST)
            razorpayOrderId: String,
            razorpayPaymentId: String,
            lastNotificationSentAt: Date,
        },
    },
    {
        timestamps: true,
    }
);

userSchema.index({ role: 1, isActive: 1 });

userSchema.pre("validate", function(next) {
    if (this.phone) {
        this.phone = normalizePhoneNumber(this.phone);
    }
    next();
});

// Phase 4 P4-8 — reverse virtual to the canonical Wallet document.
//
// Usage:
//   const user = await User.findById(id).populate("wallet");
//   user.wallet.availableBalance  // canonical
//
// This is opt-in via .populate() — existing queries that don't reference
// `wallet` see zero behavioural change.
userSchema.virtual("wallet", {
    ref: "Wallet",
    localField: "_id",
    foreignField: "ownerId",
    justOne: true,
    match: { ownerType: "CUSTOMER" },
});

// Make sure virtuals surface in `.toJSON()` / `.toObject()` so the
// frontend can read them once it migrates.
userSchema.set("toJSON", { virtuals: true });
userSchema.set("toObject", { virtuals: true });

export default mongoose.model("User", userSchema);
