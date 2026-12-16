import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { ALL_COMMISSION_FIXED_RULES, ALL_COMMISSION_TYPES } from "../constants/finance.js";

const sellerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      // Not unique: one email can register more than one shop (mobile number stays unique).
      lowercase: true,
      trim: true,
    },

    phone: {
      type: String,
      required: true,
      // Not unique: one mobile number can register more than one shop.
    },

    password: {
      type: String,
      required: true,
      select: false,
    },

    shopName: {
      type: String,
      required: true,
      trim: true,
    },

    category: {
      type: String,
      trim: true,
    },

    // Where customers pay this seller directly (order payment): QR image, UPI ID, bank account.
    paymentDetails: {
      qrImage: { type: String, trim: true, default: "" },
      upiId: { type: String, trim: true, default: "" },
      accountHolderName: { type: String, trim: true, default: "" },
      accountNumber: { type: String, trim: true, default: "" },
      ifsc: { type: String, trim: true, default: "" },
      // Set by admin after checking the bank account; automatic settlement pays only verified accounts.
      bankVerifiedAt: { type: Date, default: null },
      // Account number that was verified (verification is lost if the seller changes it).
      bankVerifiedAccount: { type: String, trim: true, default: "" },
      // Payout provider (RazorpayX) ids, created on the first settlement.
      payoutContactId: { type: String, trim: true, default: "" },
      payoutFundAccountId: { type: String, trim: true, default: "" },
      payoutFundAccountFor: { type: String, trim: true, default: "" },
    },

    // Header category chosen at registration (admin header categories, from DB).
    // The seller can add products only under this header category.
    headerCategory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      default: null,
    },

    description: {
      type: String,
      trim: true,
    },

    bannerImage: {
      type: String,
      trim: true,
    },

    // Multiple storefront cover banners, shown as a carousel on the
    // customer-facing storefront page. `bannerImage` (above) is kept for
    // backward compatibility and mirrors bannerImages[0].
    bannerImages: {
      type: [String],
      default: [],
    },

    logo: {
      type: String,
      trim: true,
    },

    deliveryTime: {
      type: String,
      trim: true,
      default: "15-25 mins",
    },

    offerTitle: {
      type: String,
      trim: true,
      default: "20% OFF up to ₹50",
    },

    offerSubtitle: {
      type: String,
      trim: true,
      default: "Use code WELCOME20 on orders above ₹199",
    },

    rating: {
      type: Number,
      default: 4.4,
    },

    address: {
      type: String,
      trim: true,
    },
    locality: {
      type: String,
      trim: true,
    },
    pincode: {
      type: String,
      trim: true,
    },
    city: {
      type: String,
      trim: true,
    },
    state: {
      type: String,
      trim: true,
    },

    documents: {
      tradeLicense: { type: String, trim: true },
      gstCertificate: { type: String, trim: true },
      idProof: { type: String, trim: true },
      shapathLicense: { type: String, trim: true },
      msmeCertificate: { type: String, trim: true },
      businessRegistration: { type: String, trim: true },
      fssaiLicense: { type: String, trim: true },
      other: { type: String, trim: true },
    },

    role: {
      type: String,
      default: "seller",
    },

    isVerified: {
      type: Boolean,
      default: false,
    },

    emailVerified: {
      type: Boolean,
      default: false,
    },

    phoneVerified: {
      type: Boolean,
      default: false,
    },

    applicationStatus: {
      type: String,
      enum: ["pending", "approved", "rejected", "suspended"],
      default: "pending",
    },

    reviewedAt: {
      type: Date,
    },

    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
    },

    rejectionReason: {
      type: String,
      trim: true,
    },

    // Status the seller had before being suspended ("approved" | "pending"),
    // so "Revoke suspension" can restore it exactly.
    statusBeforeSuspension: {
      type: String,
      enum: ["approved", "pending", null],
      default: null,
    },

    isActive: {
      type: Boolean,
      default: false,
    },

    // true = auto-suspended because the wallet balance ran out (commission).
    // Seller can still log in to recharge; recharge re-activates automatically.
    walletSuspended: {
      type: Boolean,
      default: false,
    },

    // Per-seller admin commission (replaces the old header-category-based
    // commission). `default: null` is deliberate — it's how we distinguish
    // "admin never configured a rate for this seller" (pricing falls back to
    // Setting.defaultSellerCommissionPercent) from "explicitly set to 0%".
    // A seller cannot be approved (see sellerApplicationService.js) without
    // this being set.
    commissionType: {
      type: String,
      enum: ALL_COMMISSION_TYPES,
      default: null,
    },
    commissionValue: {
      type: Number,
      default: null,
      min: 0,
    },
    commissionFixedRule: {
      type: String,
      enum: ALL_COMMISSION_FIXED_RULES,
      default: null,
    },
    commissionSetAt: {
      type: Date,
      default: null,
    },
    commissionSetBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },

    // Daily subscription fee set individually by admin during review/approval
    dailySubscriptionFee: {
      type: Number,
      default: 0,
      min: 0,
    },

    // Paid subscription (Razorpay). Withdrawals are allowed only while
    // expiresAt is in the future (when Setting.sellerSubscriptionFee > 0).
    subscription: {
      status: { type: String, enum: ["none", "active", "expired"], default: "none" },
      amount: { type: Number, default: 0 },
      paidAt: { type: Date },
      expiresAt: { type: Date },
      razorpayOrderId: { type: String, trim: true },
      razorpayPaymentId: { type: String, trim: true },
    },

    location: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number],
        default: [0, 0],
      },
    },
    serviceRadius: {
      type: Number,
      default: 5, // Default 5km
    },
    // Seller offers free delivery using their OWN delivery boys
    // (Delivery.sellerId). Customer delivery fee becomes 0 for this
    // seller's items and orders are offered only to the seller's riders.
    freeDelivery: {
      type: Boolean,
      default: false,
    },
    // Customer can choose "Takeaway" (collect the order from the shop
    // themselves). Seller can switch this off from their profile.
    takeawayEnabled: {
      type: Boolean,
      default: true,
    },
    lastLogin: Date,

    // Quick Commerce (hyperlocal, radius-gated) vs E-commerce (nationwide,
    // Shiprocket-fulfilled). Chosen once at signup; see businessTypeChangeRequest
    // for the seller-initiated, admin-approved change flow.
    businessType: {
      type: String,
      enum: ["quick_commerce", "ecommerce"],
      required: true,
      default: "quick_commerce",
    },

    businessTypeChangeRequest: {
      requestedType: {
        type: String,
        enum: ["quick_commerce", "ecommerce"],
      },
      reason: {
        type: String,
        trim: true,
      },
      status: {
        type: String,
        enum: ["none", "pending", "approved", "rejected"],
        default: "none",
      },
      requestedAt: Date,
      reviewedAt: Date,
      reviewedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Admin",
      },
      adminNote: {
        type: String,
        trim: true,
      },
    },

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
    onboardingPayment: {
      status: {
        type: String,
        // "due" = new shop, fee is deducted from the seller wallet once it has the money.
        enum: ["pending", "due", "completed", "exempt"],
        default: "pending",
      },
      amount: {
        type: Number,
        default: 0,
      },
      razorpayOrderId: {
        type: String,
        trim: true,
      },
      razorpayPaymentId: {
        type: String,
        trim: true,
      },
      paidAt: Date,
    },
  },
  { timestamps: true },
);

sellerSchema.index({ location: "2dsphere" });
sellerSchema.index({ isActive: 1, isVerified: 1 });
sellerSchema.index({ businessType: 1 });

// Hash password before saving
sellerSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Compare password
sellerSchema.methods.comparePassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

export default mongoose.model("Seller", sellerSchema);
