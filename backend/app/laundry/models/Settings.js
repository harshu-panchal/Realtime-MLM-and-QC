import mongoose from 'mongoose';

const COMMISSION_TRIGGERS = {
  delivered_paid: 'Order is delivered and paid',
  delivered: 'Order is delivered',
};

const AUTO_NOTIFICATIONS = {
  orderStatus: 'Order status updates',
  driverAssignment: 'Driver assignment',
  referralJoined: 'Referral joined',
  commissionCredited: 'Commission credited',
  tripUpdates: 'Trip updates: driver on the way and arrived',
  logisticsUpdates: 'Drop-off and collection reminders, and pickup or return changes',
};

const policySectionSchema = new mongoose.Schema(
  {
    heading: { type: String, required: true, trim: true, maxlength: 100 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { _id: false },
);

const faqSchema = new mongoose.Schema(
  {
    question: { type: String, required: true, trim: true, maxlength: 200 },
    answer: { type: String, required: true, trim: true, maxlength: 1000 },
  },
  { _id: false },
);

const audienceContentSchema = (defaults) => ({
  termsTitle: { type: String, default: defaults.termsTitle, maxlength: 120 },
  termsUpdatedAt: { type: Date, default: Date.now },
  termsSections: { type: [policySectionSchema], default: () => defaults.termsSections },
  privacyPolicy: { type: String, default: defaults.privacyPolicy, maxlength: 4000 },
  supportTitle: { type: String, default: defaults.supportTitle, maxlength: 120 },
  helplinePhone: { type: String, default: defaults.helplinePhone, maxlength: 30 },
  whatsappNumber: { type: String, default: defaults.whatsappNumber, maxlength: 30 },
  supportEmail: { type: String, default: defaults.supportEmail, maxlength: 120 },
  supportHours: { type: String, default: defaults.supportHours, maxlength: 120 },
  officeAddress: { type: String, default: defaults.officeAddress, maxlength: 240 },
  emergencyNote: { type: String, default: defaults.emergencyNote, maxlength: 500 },
  faqs: { type: [faqSchema], default: () => defaults.faqs },
});

const DEFAULT_USER_CONTENT = {
  termsTitle: 'Customer Terms & Conditions',
  termsSections: [
    {
      heading: 'Pickup & Delivery',
      body: 'Orders are collected within your chosen pickup slot. Standard turnaround is 48 hours unless specified otherwise for delicate or dry-clean garments.',
    },
    {
      heading: 'Pricing, Offers & GST',
      body: 'All service prices, platform fees, delivery fees, applicable coupon discounts and GST are shown transparently on your bill before checkout.',
    },
    {
      heading: 'Cancellations & Refunds',
      body: 'You may cancel a booking any time before pickup; prepaid or wallet amounts return to your FreshFold wallet. After pickup, submit a refund request from your order details page.',
    },
    {
      heading: 'Garment Care & OTP Handover',
      body: 'Share your pickup OTP when handing over garments and share your delivery OTP only after inspecting your delivered clothes.',
    },
  ],
  privacyPolicy:
    'We collect your name, phone number, pickup/delivery addresses and GPS coordinates strictly to fulfil laundry bookings, assign delivery partners and send order updates.',
  supportTitle: 'Customer Support & Helpline',
  helplinePhone: '+91 1800 120 4500',
  whatsappNumber: '+91 98765 43210',
  supportEmail: 'support@freshfold.in',
  supportHours: 'Daily, 8:00 AM – 10:00 PM IST',
  officeAddress: 'FreshFold Central Hub, Vijay Nagar, Indore',
  emergencyNote: 'Need help with a live pickup or missing item? Call our helpline with your order code (e.g. #FF-1042).',
  faqs: [
    {
      question: 'How do I apply a coupon or offer?',
      answer: 'Browse active offers in the Offers & Coupons section or enter a promo code on the checkout Review screen before placing your order.',
    },
    {
      question: 'When are refunds credited?',
      answer: 'Cancelled prepaid orders and approved refunds are credited immediately to your FreshFold wallet.',
    },
  ],
};

const DEFAULT_DRIVER_CONTENT = {
  termsTitle: 'Driver Partner Terms & Conditions',
  termsSections: [
    {
      heading: 'Partner Verification & Compliance',
      body: 'Drivers must maintain valid identity documents, an active driving licence and up-to-date vehicle registration. Expired documents automatically pause dispatch eligibility.',
    },
    {
      heading: 'Trip Acceptance & OTP Protocol',
      body: 'Verify garment bag counts and collect the customer pickup OTP before leaving the doorstep. Never mark a delivery complete without verifying the customer delivery OTP.',
    },
    {
      heading: 'Cash-on-Delivery (COD) Settlement',
      body: 'All COD cash collected from customers must be accurately recorded in the app and deposited at the hub within the settlement schedule.',
    },
    {
      heading: 'Payouts & Platform Commission',
      body: 'Trip earnings are calculated from measured trip distance and the active per-km rate, net of applicable platform commission and GST.',
    },
  ],
  privacyPolicy:
    'While you are online, the driver app collects live GPS coordinates to offer nearby trips, calculate trip distance and share live arrival status with customers.',
  supportTitle: 'Driver Partner Helpline',
  helplinePhone: '+91 1800 120 4599',
  whatsappNumber: '+91 98765 43211',
  supportEmail: 'partners@freshfold.in',
  supportHours: 'Daily, 7:00 AM – 11:00 PM IST',
  officeAddress: 'FreshFold Partner Desk, Vijay Nagar, Indore',
  emergencyNote: 'Facing customer unavailability, wrong address or vehicle breakdown during an active trip? Call the Partner Helpline immediately.',
  faqs: [
    {
      question: 'Why am I not receiving trip offers?',
      answer: 'Ensure your status is Online, GPS permission is granted, and your driving licence is valid and verified.',
    },
    {
      question: 'How are trip payouts settled?',
      answer: 'Completed trip earnings appear in your History & Earnings tab and are settled by the operations team against your payout reference.',
    },
  ],
};

const slotSchema = new mongoose.Schema(
  {
    id: String,
    label: String,
    start: String,
    end: String,
    open: Boolean,
    // Most pickups this time takes on one day; 0 means no limit.
    capacity: { type: Number, default: 0 },
  },
  { _id: false },
);

const slot = (id, label, start, end, open = true) => ({ id, label, start, end, open });

const defaultSlots = () => [
  slot('8-10', '8 – 10 AM', '08:00', '10:00'),
  slot('10-12', '10 AM – 12 PM', '10:00', '12:00'),
  slot('14-16', '2 – 4 PM', '14:00', '16:00'),
  slot('17-19', '5 – 7 PM', '17:00', '19:00', false),
  slot('19-21', '7 – 9 PM', '19:00', '21:00'),
];

// Base fee + a stretch of included distance + a rate for whatever is beyond it.
// Used for customer pickup/delivery fees and for driver payouts alike.
const tieredFeeSchema = new mongoose.Schema(
  {
    baseFee: { type: Number, default: 0, min: 0, max: 10000 },
    includedKm: { type: Number, default: 0, min: 0, max: 100 },
    perKmAfter: { type: Number, default: 0, min: 0, max: 1000 },
  },
  { _id: false },
);

const settingsSchema = new mongoose.Schema({
  key: { type: String, default: 'main', unique: true },
  orderRules: {
    minOrder: { type: Number, default: 150 },
    codEnabled: { type: Boolean, default: true },
  },
  slots: { type: [slotSchema], default: defaultSlots },
  // Fees, GST and driver pay. Customers pay ₹0 in booking fees; GST applies only when enabled.
  billing: {
    platformFee: { type: Number, default: 0 },
    pickupFee: { type: Number, default: 0 },
    deliveryFee: { type: Number, default: 0 },
    freeDeliveryAbove: { type: Number, default: 0 }, // 0 means never free
    gst: {
      enabled: { type: Boolean, default: false },
      serviceRate: { type: Number, default: 18 },
      feeRate: { type: Number, default: 18 }, // fees and driver commission
      sac: { type: String, default: '999712' },
      gstin: { type: String, default: '' },
      legalName: { type: String, default: '' },
      address: { type: String, default: '' },
      state: { type: String, default: '' },
    },
    // A trip pays its distance times the rate per km. Drivers cannot be
    // assigned until the rate is set.
    driver: {
      pickupPerKm: { type: Number, default: 0 },
      deliveryPerKm: { type: Number, default: 0 },
      commissionRate: { type: Number, default: 0 },
    },
    // What an independent (non-seller-owned) driver is paid for a trip: a base
    // fee, a stretch of included distance, then a rate per km beyond it.
    driverPayout: {
      pickup: { type: tieredFeeSchema, default: () => ({}) },
      delivery: { type: tieredFeeSchema, default: () => ({}) },
    },
    // What a customer is charged for a trip, in the same base+included+extra
    // shape. Takes effect only once logistics.pickupChargesEnabled /
    // returnChargesEnabled is switched on; until then customers pay ₹0.
    customerFee: {
      pickup: { type: tieredFeeSchema, default: () => ({}) },
      delivery: { type: tieredFeeSchema, default: () => ({}) },
    },
    // Where trip distances are measured from.
    shop: { address: String, lat: Number, lng: Number },
  },
  // The platform's share of a partner shop's item total, in percent.
  shopCommissionRate: { type: Number, default: 10, min: 0, max: 100 },
  // How far a customer may be from a shop (straight-line, stretched for roads)
  // for that shop to be shown to them at all.
  discovery: {
    radiusKm: { type: Number, default: 10, min: 1, max: 100 },
  },
  // Automatic assignment of trips to drivers by live location.
  dispatch: {
    enabled: { type: Boolean, default: true },
    radiusKm: { type: Number, default: 5 },
    offerSeconds: { type: Number, default: 120 }, // time a driver has to answer
    leadMinutes: { type: Number, default: 60 }, // search starts this long before pickup
  },
  // Seller personal drivers, zone broadcasts and the rules around them.
  assignment: {
    personalDriversEnabled: { type: Boolean, default: true },
    driverSelfRegistration: { type: Boolean, default: true },
    requireAdminVerification: { type: Boolean, default: true },
    independentDriversEnabled: { type: Boolean, default: true },
    // What the seller's estimate starts at, and the most they may enter.
    personalMinutesDefault: { type: Number, default: 60, min: 5, max: 1440 },
    personalMinutesMax: { type: Number, default: 240, min: 5, max: 1440 },
    // The seller's own driver must be found at least this long before pickup.
    pickupBufferMinutes: { type: Number, default: 30, min: 0, max: 720 },
    // How long a driver has to answer a seller's request for them.
    personalOfferMinutes: { type: Number, default: 15, min: 1, max: 240 },
    broadcastSeconds: { type: Number, default: 300, min: 30, max: 3600 },
    maxBroadcastRetries: { type: Number, default: 3, min: 0, max: 20 },
    maxActiveBookings: { type: Number, default: 5, min: 1, max: 50 },
    maxBroadcastRadiusKm: { type: Number, default: 10, min: 1, max: 100 },
    // Broadcast on its own when the seller's window closes with no driver.
    autoBroadcast: { type: Boolean, default: false },
    // Ask the seller's own eligible drivers automatically, as soon as a trip
    // needs one, instead of waiting for the seller to pick one manually. Off
    // by default so existing manual seller-assignment flows are unaffected.
    autoPersonalBroadcast: { type: Boolean, default: false },
    // Minutes after a failed broadcast before the admin is alerted.
    escalationMinutes: { type: Number, default: 30, min: 1, max: 1440 },
    // Cancellations after accepting that a driver may make in a day.
    driverCancelLimitPerDay: { type: Number, default: 3, min: 0, max: 50 },
    // A shop's outstanding commission (unsettled orders) at or above this amount
    // blocks it from accepting new bookings, until it pays down below it again.
    // 0 means no threshold is enforced.
    commissionSettlementThreshold: { type: Number, default: 0, min: 0, max: 10_000_000 },
    // A softer, earlier amount than commissionSettlementThreshold: crossing it
    // only warns the shop (recomputeCommissionHold's `warn`), it does not block
    // bookings. 0 means no warning is raised. Ignored once it is at or above
    // the hold threshold, so it never ends up the stricter of the two.
    commissionWarnThreshold: { type: Number, default: 0, min: 0, max: 10_000_000 },
    // How many days a shop must wait after asking for a payout before it may
    // ask again (any outcome counts). 0 means no limit.
    payoutRequestCooldownDays: { type: Number, default: 0, min: 0, max: 365 },
    // A one-time fee charged to a driver the moment an admin first approves
    // them, paid online before they may go online. 0 means no fee is charged.
    // Already-approved drivers are never charged retroactively.
    driverOnboardingFee: { type: Number, default: 0, min: 0, max: 100_000 },
  },
  // How customers may send clothes to a shop and get them back. Every option is
  // on by default, so bookings carry on as before until an admin changes this.
  logistics: {
    selfDropOffEnabled: { type: Boolean, default: true },
    sellerPickupEnabled: { type: Boolean, default: true },
    selfCollectionEnabled: { type: Boolean, default: true },
    sellerDeliveryEnabled: { type: Boolean, default: true },
    // Disabled: customers pay no pickup or delivery charges while booking.
    pickupChargesEnabled: { type: Boolean, default: false },
    returnChargesEnabled: { type: Boolean, default: false },
    // Disabled: sellers may not add customer pickup or delivery charges.
    sellerFeeOverride: { type: Boolean, default: false },
    // A slot must start at least this long after booking.
    minLeadMinutes: { type: Number, default: 0, min: 0, max: 1440 },
    bookingDaysAhead: { type: Number, default: 4, min: 1, max: 14 },
    // Reminders and no-shows.
    dropOffReminderMinutes: { type: Number, default: 60, min: 0, max: 1440 },
    dropOffGraceMinutes: { type: Number, default: 120, min: 0, max: 2880 },
    collectionReminderHours: { type: Number, default: 24, min: 1, max: 720 },
    uncollectedDays: { type: Number, default: 7, min: 1, max: 90 },
    // Changes to a booking's pickup or return method.
    customerChangesEnabled: { type: Boolean, default: true },
    returnChangeAfterHandover: { type: Boolean, default: true },
    maxChangesPerOrder: { type: Number, default: 3, min: 0, max: 20 },
  },
  // Nothing is paid out until an admin saves a complete set of rules.
  referral: {
    confirmed: { type: Boolean, default: false },
    levels: { type: [Number], default: () => [null, null, null] },
    trigger: { type: String, enum: Object.keys(COMMISSION_TRIGGERS), default: 'delivered_paid' },
    minOwnOrders: { type: Number, default: null },
    minWithdrawal: { type: Number, default: null },
  },
  autoNotifications: {
    orderStatus: { type: Boolean, default: true },
    driverAssignment: { type: Boolean, default: true },
    referralJoined: { type: Boolean, default: true },
    commissionCredited: { type: Boolean, default: true },
    tripUpdates: { type: Boolean, default: true },
    logisticsUpdates: { type: Boolean, default: true },
  },
  offerSettings: {
    autoApplyEnabled: { type: Boolean, default: true },
    allowStacking: { type: Boolean, default: false },
    maxStackedOffers: { type: Number, default: 2, min: 1, max: 5 },
    reversalPolicyOnCancel: {
      type: String,
      enum: ['before_pickup_only', 'always_restore', 'never_restore'],
      default: 'before_pickup_only',
    },
    restoreOnRefund: { type: Boolean, default: false },
    reservationTtlMinutes: { type: Number, default: 15, min: 1, max: 120 },
    walletCombinableWithOffers: { type: Boolean, default: true },
    maxWalletUsagePercent: { type: Number, default: 100, min: 0, max: 100 },
    showIneligibleOffers: { type: Boolean, default: true },
  },
  legalAndSupport: {
    user: audienceContentSchema(DEFAULT_USER_CONTENT),
    driver: audienceContentSchema(DEFAULT_DRIVER_CONTENT),
  },
});

const Settings = mongoose.model('LaundrySettings', settingsSchema, 'laundry_settings');

/** The single settings document, created with defaults on first use. */
async function getSettings() {
  const existing = await Settings.findOne({ key: 'main' });
  if (existing) return existing;
  try {
    return await Settings.create({ key: 'main' });
  } catch (err) {
    // Another request created it first.
    if (err.code === 11000) return Settings.findOne({ key: 'main' });
    throw err;
  }
}

export { Settings, getSettings, COMMISSION_TRIGGERS, AUTO_NOTIFICATIONS };
