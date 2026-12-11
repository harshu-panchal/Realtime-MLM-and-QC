import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const OFFER_TYPES = [
  'percentage',
  'flat',
  'service_specific',
  'welcome',
  'first_booking',
  'automatic',
  'quantity_based',
  'buy_x_get_y',
  'package_discount',
  'seasonal',
];

const OFFER_TYPE_LABELS = {
  percentage: 'Percentage Discount',
  flat: 'Flat Discount',
  service_specific: 'Service-Specific Discount',
  welcome: 'Welcome Offer',
  first_booking: 'First Booking Discount',
  automatic: 'Automatic Discount',
  quantity_based: 'Quantity-Based Discount',
  buy_x_get_y: 'Buy X Get Y',
  package_discount: 'Package Discount',
  seasonal: 'Seasonal Offer',
};

const OFFER_STATUSES = ['active', 'inactive', 'scheduled', 'expired', 'archived'];
const DISCOUNT_TYPES = ['percent', 'flat', 'buy_x_get_y'];
const BANNER_THEMES = ['blue', 'green', 'navy', 'amber'];
const CUSTOMER_ELIGIBILITY_TYPES = [
  'all',
  'new',
  'existing',
  'selected',
  'inactive_recent',
  'missing_service',
];

const quantityTierSchema = new mongoose.Schema(
  {
    minQty: { type: Number, required: true, min: 1 },
    discountType: { type: String, enum: ['percent', 'flat'], required: true },
    value: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const offerSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 80, default: '' },
    code: { type: String, uppercase: true, trim: true, maxlength: 24 },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    bannerImage: { type: String, default: '' },
    bannerTheme: { type: String, enum: BANNER_THEMES, default: 'blue' },

    offerType: { type: String, enum: OFFER_TYPES, default: 'percentage', index: true },
    // Kept for backwards compatibility with legacy Catalog offer callers.
    type: { type: String, enum: ['flat', 'percent'], default: 'percent' },
    discountType: { type: String, enum: DISCOUNT_TYPES, default: 'percent' },
    value: { type: Number, required: true, min: 0 },
    maxDiscount: { type: Number, default: null, min: 0 },

    // Legacy alias kept alongside explicit booking & eligible service minimums.
    minimum: { type: Number, default: 0, min: 0 },
    minBookingAmount: { type: Number, default: 0, min: 0 },
    minEligibleAmount: { type: Number, default: 0, min: 0 },

    applyToDelivery: { type: Boolean, default: false },
    applyToPickup: { type: Boolean, default: false },
    autoApply: { type: Boolean, default: false, index: true },
    stackable: { type: Boolean, default: false },
    priority: { type: Number, default: 0 },

    // Service-specific scope
    applyToAllServices: { type: Boolean, default: true },
    applicableServices: [{ type: ObjectId, ref: 'LaundryService' }],
    applicableCategories: [{ type: String }],
    applicablePackages: [{ type: ObjectId, ref: 'LaundryService' }],
    eligibleGarments: [{ type: ObjectId, ref: 'LaundryService' }],

    serviceRules: {
      minWeightKg: { type: Number, default: 0, min: 0 },
      minGarmentQty: { type: Number, default: 0, min: 0 },
      minShoePairs: { type: Number, default: 0, min: 0 },
      minPackageCount: { type: Number, default: 0, min: 0 },
    },

    quantityConfig: {
      minQty: { type: Number, default: 1, min: 1 },
      pricingUnit: { type: String, enum: ['any', 'piece', 'kg', 'pack', 'pair'], default: 'any' },
      tiers: { type: [quantityTierSchema], default: [] },
    },

    buyXGetY: {
      buyQty: { type: Number, default: 1, min: 1 },
      getQty: { type: Number, default: 1, min: 1 },
      getDiscountPercent: { type: Number, default: 100, min: 1, max: 100 },
      applyTo: { type: String, enum: ['cheapest_eligible', 'specific_service'], default: 'cheapest_eligible' },
      rewardServiceId: { type: ObjectId, ref: 'LaundryService', default: null },
      repeatBundles: { type: Boolean, default: true },
    },

    validity: {
      startDate: { type: Date, default: null, index: true },
      endDate: { type: Date, default: null, index: true },
      startTime: { type: String, default: '' },
      endTime: { type: String, default: '' },
      daysOfWeek: { type: [Number], default: [] },
    },

    customerEligibility: {
      type: { type: String, enum: CUSTOMER_ELIGIBILITY_TYPES, default: 'all' },
      selectedCustomers: [{ type: ObjectId, ref: 'LaundryCustomer' }],
      inactiveDays: { type: Number, default: 30, min: 1 },
      missingServiceIds: [{ type: ObjectId, ref: 'LaundryService' }],
      missingCategories: [{ type: String }],
      newCustomerDays: { type: Number, default: 30, min: 0 },
    },

    usageLimits: {
      totalLimit: { type: Number, default: null, min: 1 },
      perCustomerLimit: { type: Number, default: null, min: 1 },
      firstOrderOnly: { type: Boolean, default: false },
    },
    // Legacy top-level mirror kept in sync for backward compatibility.
    firstOrderOnly: { type: Boolean, default: false },

    usageStats: {
      reservedCount: { type: Number, default: 0, min: 0 },
      redeemedCount: { type: Number, default: 0, min: 0 },
      totalDiscountGiven: { type: Number, default: 0, min: 0 },
    },

    status: { type: String, enum: OFFER_STATUSES, default: 'active', index: true },
    active: { type: Boolean, default: true, index: true },

    createdBy: { type: ObjectId, ref: 'LaundryAdmin', default: null },
    updatedBy: { type: ObjectId, ref: 'LaundryAdmin', default: null },
    demo: Boolean,
  },
  { timestamps: true },
);

// Sparse unique index lets automatic offers exist with or without a coupon code.
offerSchema.index({ code: 1 }, { unique: true, sparse: true });
offerSchema.index({ status: 1, active: 1, 'validity.startDate': 1, 'validity.endDate': 1 });
offerSchema.index({ offerType: 1, autoApply: 1, status: 1 });
offerSchema.index({ applicableCategories: 1 });
offerSchema.index({ applicableServices: 1 });

/** Keeps legacy and extended fields normalized before saving. */
offerSchema.pre('validate', function syncLegacyFields() {
  if (!this.name && this.code) this.name = this.code;
  if (this.code === '' || this.code === null) this.code = undefined;

  // Sync legacy type <-> discountType
  if (this.isModified('discountType') && !this.isModified('type')) {
    this.type = this.discountType === 'flat' ? 'flat' : 'percent';
  } else if (this.isModified('type') && !this.isModified('discountType')) {
    this.discountType = this.type === 'flat' ? 'flat' : 'percent';
  } else if (!this.discountType) {
    this.discountType = this.type === 'flat' ? 'flat' : 'percent';
  }

  if (this.offerType === 'buy_x_get_y') {
    this.discountType = 'buy_x_get_y';
  }

  // Sync legacy minimum <-> minBookingAmount
  if (this.isModified('minBookingAmount') && !this.isModified('minimum')) {
    this.minimum = this.minBookingAmount ?? 0;
  } else if (this.isModified('minimum') && !this.isModified('minBookingAmount')) {
    this.minBookingAmount = this.minimum ?? 0;
  }

  // Sync firstOrderOnly
  if (this.isModified('usageLimits.firstOrderOnly') && !this.isModified('firstOrderOnly')) {
    this.firstOrderOnly = Boolean(this.usageLimits?.firstOrderOnly);
  } else if (this.isModified('firstOrderOnly') && !this.isModified('usageLimits.firstOrderOnly')) {
    this.usageLimits = this.usageLimits || {};
    this.usageLimits.firstOrderOnly = Boolean(this.firstOrderOnly);
  }
  if (this.offerType === 'first_booking') {
    this.firstOrderOnly = true;
    this.usageLimits = this.usageLimits || {};
    this.usageLimits.firstOrderOnly = true;
  }

  // Sync status <-> active
  if (this.isModified('status') && !this.isModified('active')) {
    this.active = this.status === 'active' || this.status === 'scheduled';
  } else if (this.isModified('active') && !this.isModified('status')) {
    this.status = this.active ? 'active' : 'inactive';
  }

  if (this.offerType === 'automatic') {
    this.autoApply = true;
  }
});

/** Computes live effective status from status field and validity window. */
offerSchema.methods.effectiveStatus = function effectiveStatus(now = new Date()) {
  if (this.status === 'archived') return 'archived';
  if (this.status === 'inactive' || !this.active) return 'inactive';
  if (this.validity?.endDate && now > new Date(this.validity.endDate)) return 'expired';
  if (this.validity?.startDate && now < new Date(this.validity.startDate)) return 'scheduled';
  if (this.status === 'scheduled') return 'scheduled';
  if (this.status === 'expired') return 'expired';
  return 'active';
};

offerSchema.methods.bannerImageUrl = function bannerImageUrl() {
  if (!this.bannerImage) return null;
  const version = this.bannerImage.split('/').pop();
  return `/api/offers/${this.id}/image?v=${version}`;
};

const Offer = mongoose.models.LaundryOffer || mongoose.model('LaundryOffer', offerSchema, 'laundry_offers');

export { Offer, OFFER_TYPES, OFFER_TYPE_LABELS, OFFER_STATUSES, DISCOUNT_TYPES, BANNER_THEMES, CUSTOMER_ELIGIBILITY_TYPES };
