import mongoose from "mongoose";
import {
    ALL_DELIVERY_PRICING_MODES,
    ALL_HANDLING_FEE_STRATEGIES,
} from "../constants/finance.js";

const settingSchema = new mongoose.Schema(
    {
        // General
        appName: {
            type: String,
            default: "REALTIME",
        },
        supportEmail: {
            type: String,
            default: "support@appzeto.com",
        },
        supportPhone: {
            type: String,
            default: "",
        },
        currencySymbol: {
            type: String,
            default: "₹",
        },
        currencyCode: {
            type: String,
            default: "INR",
        },
        timezone: {
            type: String,
            default: "Asia/Kolkata",
        },

        // MLM & Commission Capping
        userDailyCommissionCap: {
            type: Number,
            default: 25000,
            min: 0,
        },
        mlmEnabled: {
            type: Boolean,
            default: true,
        },
        vendorRegistrationFee: {
            type: Number,
            default: 1000,
            min: 0,
        },
        riderRegistrationFee: {
            type: Number,
            default: 500,
            min: 0,
        },
        riderDailySubscriptionFee: {
            type: Number,
            default: 0,
            min: 0,
        },
        userWeeklySubscriptionFee: {
            type: Number,
            default: 50,
            min: 0,
        },
        // Withdrawal deductions (% of the requested amount). User receives the rest.
        withdrawalTdsPercent: {
            type: Number,
            default: 5,
            min: 0,
            max: 100,
        },
        withdrawalServiceChargePercent: {
            type: Number,
            default: 5,
            min: 0,
            max: 100,
        },
        withdrawalAdminChargePercent: {
            type: Number,
            default: 15,
            min: 0,
            max: 100,
        },
        // Seller paid subscription: required (when fee > 0) to request withdrawals.
        sellerSubscriptionFee: {
            type: Number,
            default: 0,
            min: 0,
        },
        sellerSubscriptionValidityDays: {
            type: Number,
            default: 30,
            min: 1,
        },
        // Platform commission % recorded on each POS (counter) bill. 0 = none.
        posCommissionPercent: {
            type: Number,
            default: 0,
            min: 0,
            max: 100,
        },
        // Seller commission wallet: seller is auto-suspended when the wallet
        // balance drops to/below this amount, and re-activated on recharge.
        sellerMinWalletBalance: {
            type: Number,
            default: 0,
            min: 0,
        },
        // Minimum amount a seller can add in one wallet recharge.
        sellerMinWalletRecharge: {
            type: Number,
            default: 100,
            min: 1,
        },
        // Extra % cut only when the user picks "Quick Transfer".
        withdrawalQuickTransferPercent: {
            type: Number,
            default: 2,
            min: 0,
            max: 100,
        },

        // Company bank account shown to customers / sellers / riders for wallet deposits.
        companyBankDetails: {
            accountHolderName: { type: String, trim: true, default: "" },
            bankName: { type: String, trim: true, default: "" },
            accountNumber: { type: String, trim: true, default: "" },
            ifsc: { type: String, trim: true, default: "" },
            upiId: { type: String, trim: true, default: "" },
            qrImage: { type: String, trim: true, default: "" },
        },
        // Minimum amount for one wallet deposit request (rupees).
        walletDepositMinAmount: {
            type: Number,
            default: 1,
            min: 1,
        },
        // Automatic daily seller bank settlement (Asia/Kolkata time).
        sellerSettlementEnabled: {
            type: Boolean,
            default: false,
        },
        // "HH:mm" in Asia/Kolkata.
        sellerSettlementTime: {
            type: String,
            default: "10:00",
        },
        // Settle only when the payable amount is at least this much (rupees).
        sellerSettlementMinAmount: {
            type: Number,
            default: 100,
            min: 1,
        },

        // Branding
        logoUrl: { type: String, default: "/rlogo.png" },
        faviconUrl: { type: String, default: "/rlogo.png" },
        customerSplashImage: {
            type: String,
            default: "",
        },
        deliverySplashImage: {
            type: String,
            default: "",
        },
        primaryColor: {
            type: String,
            default: "#0ea5e9",
        },
        secondaryColor: {
            type: String,
            default: "#64748b",
        },

        // Legal
        companyName: String,
        taxId: String,
        address: String,

        // Social
        facebook: String,
        twitter: String,
        instagram: String,
        linkedin: String,
        youtube: String,

        // Apps
        playStoreLink: String,
        appStoreLink: String,

        // SEO
        metaTitle: String,
        metaDescription: String,
        metaKeywords: String,
        keywords: [{ type: String }], // Array for structured SEO keywords

        // Optional: multi-tenant (null = default tenant)
        tenantId: {
            type: mongoose.Schema.Types.ObjectId,
            default: null,
            index: true,
        },

        // Returns / logistics configuration
        // (returnDeliveryCommission was removed)

        /**
         * Finance / delivery pricing rules (single source of truth).
         * Existing keys are kept for backward compatibility.
         */
        deliveryPricingMode: {
            type: String,
            enum: ALL_DELIVERY_PRICING_MODES,
            default: "distance_based",
        },
        pricingMode: {
            type: String,
            enum: ALL_DELIVERY_PRICING_MODES,
            default: "distance_based",
        },
        customerBaseDeliveryFee: {
            type: Number,
            default: 30,
            min: 0,
        },
        baseDeliveryCharge: {
            type: Number,
            default: 30,
            min: 0,
        },
        baseDistanceCapacityKm: {
            type: Number,
            default: 0.5,
            min: 0,
        },
        incrementalKmSurcharge: {
            type: Number,
            default: 10,
            min: 0,
        },
        fixedDeliveryFee: {
            type: Number,
            default: 30,
            min: 0,
        },
        
        // --- NEW Delivery Distance & Earning Settings ---
        customerPricingType: {
            type: String,
            enum: ["fixed", "distance"],
            default: "distance",
        },
        customerFixedCharge: {
            type: Number,
            default: 24,
            min: 0,
        },
        customerBaseDistance: {
            type: Number,
            default: 4,
            min: 0,
        },
        customerBaseCharge: {
            type: Number,
            default: 24,
            min: 0,
        },
        customerExtraPerKm: {
            type: Number,
            default: 6,
            min: 0,
        },
        
        riderEarningType: {
            type: String,
            enum: ["fixed", "distance"],
            default: "distance",
        },
        riderFixedEarning: {
            type: Number,
            default: 20,
            min: 0,
        },
        riderBaseDistance: {
            type: Number,
            default: 4,
            min: 0,
        },
        riderBaseEarning: {
            type: Number,
            default: 25,
            min: 0,
        },
        riderExtraPerKm: {
            type: Number,
            default: 5,
            min: 0,
        },
        // ------------------------------------------------
        handlingFeeStrategy: {
            type: String,
            enum: ALL_HANDLING_FEE_STRATEGIES,
            default: "highest_category_fee",
        },
        // Fallback commission % applied when a seller has no per-seller
        // commissionValue configured yet (see pricingService.resolveSellerCommissionConfig).
        defaultSellerCommissionPercent: {
            type: Number,
            default: 10,
            min: 0,
            max: 100,
        },
        codEnabled: {
            type: Boolean,
            default: true,
        },
        onlineEnabled: {
            type: Boolean,
            default: true,
        },
        lowStockAlertsEnabled: {
            type: Boolean,
            default: true,
        },
        productApproval: {
            sellerCreateRequiresApproval: {
                type: Boolean,
                default: false,
            },
            sellerEditRequiresApproval: {
                type: Boolean,
                default: false,
            },
        },
        categoriesBanner: {
            image: {
                type: String,
                default: "",
            },
            badgeText: {
                type: String,
                default: "KIRANA STORE",
            },
            title: {
                type: String,
                default: "Everything you need, in one place",
            },
            buttonText: {
                type: String,
                default: "Shop Now",
            },
            buttonLink: {
                type: String,
                default: "/",
            },
            isVisible: {
                type: Boolean,
                default: true,
            },
        },
        homeVideoBanner: {
            videoUrl: {
                type: String,
                default: "",
            },
            isVisible: {
                type: Boolean,
                default: false,
            },
        },
    },
    {
        timestamps: true,
    }
);

settingSchema.pre("save", function syncFinanceAliases(next) {
    if (!this.pricingMode && this.deliveryPricingMode) {
        this.pricingMode = this.deliveryPricingMode;
    }
    if (!this.deliveryPricingMode && this.pricingMode) {
        this.deliveryPricingMode = this.pricingMode;
    }

    if (this.baseDeliveryCharge == null) {
        this.baseDeliveryCharge = this.customerBaseDeliveryFee ?? 30;
    }
    if (this.customerBaseDeliveryFee == null) {
        this.customerBaseDeliveryFee = this.baseDeliveryCharge ?? 30;
    }

    if (this.fixedDeliveryFee == null) {
        this.fixedDeliveryFee = this.baseDeliveryCharge ?? this.customerBaseDeliveryFee ?? 30;
    }

    next();
});

export default mongoose.model("Setting", settingSchema);
