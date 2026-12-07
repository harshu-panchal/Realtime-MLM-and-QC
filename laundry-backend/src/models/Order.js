const mongoose = require('mongoose');

// An order's `stage` is an index into this list.
const STAGES = [
  'Booking confirmed',
  'Pickup assigned',
  'Picked up',
  'Processing / washing',
  'Ready for delivery',
  'Out for delivery',
  'Delivered',
];

const STAGE = {
  BOOKED: 0,
  PICKUP_ASSIGNED: 1,
  PICKED_UP: 2,
  PROCESSING: 3,
  READY: 4,
  OUT_FOR_DELIVERY: 5,
  DELIVERED: 6,
};

const itemSchema = new mongoose.Schema(
  {
    serviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Service' },
    name: String,
    category: String,
    categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    categoryName: String,
    subcategoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subcategory', default: null },
    subcategoryName: String,
    // For a partner shop's item: the general service type of its category.
    serviceType: String,
    unit: String,
    qty: Number,
    price: Number,
    amount: Number,
    isOfferEligible: { type: Boolean, default: false },
    eligibleDiscount: { type: Number, default: 0 },
  },
  { _id: false },
);

const offerSnapshotSchema = new mongoose.Schema(
  {
    offerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Offer', default: null },
    name: String,
    code: String,
    offerType: String,
    discountType: String,
    value: Number,
    maxDiscount: Number,
    eligibleAmount: Number,
    discountAmount: Number,
    deliveryDiscount: { type: Number, default: 0 },
    pickupDiscount: { type: Number, default: 0 },
    autoApplied: { type: Boolean, default: false },
    eligibleItemIds: [{ type: mongoose.Schema.Types.ObjectId }],
    redemptionId: { type: mongoose.Schema.Types.ObjectId, ref: 'OfferRedemption', default: null },
    appliedAt: Date,
  },
  { _id: false },
);

// The GST charged on this order, fixed at the moment it was placed.
const gstSchema = new mongoose.Schema(
  {
    enabled: Boolean,
    serviceRate: Number,
    feeRate: Number,
    sac: String,
    serviceTaxable: Number,
    feeTaxable: Number,
    serviceCgst: Number,
    serviceSgst: Number,
    feeCgst: Number,
    feeSgst: Number,
    seller: {
      legalName: String,
      gstin: String,
      address: String,
      state: String,
    },
  },
  { _id: false },
);

const orderSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true, index: true },
  customerName: { type: String, required: true },
  phone: { type: String, required: true },
  address: { type: String, required: true },
  area: { type: String, required: true },
  // The map pin of the address, if the customer set one.
  location: { type: new mongoose.Schema({ lat: Number, lng: Number }, { _id: false }) },
  // The service zone of the address when the order was placed.
  zone: { type: new mongoose.Schema({ id: mongoose.Schema.Types.ObjectId, name: String }, { _id: false }) },
  outsideZone: { type: Boolean, default: false },
  // The partner shop booked, with where it was then. Absent for general bookings.
  shop: {
    type: new mongoose.Schema(
      {
        id: mongoose.Schema.Types.ObjectId,
        name: String,
        address: String,
        lat: Number,
        lng: Number,
        commissionRate: Number,
        commissionGstRate: Number,
      },
      { _id: false },
    ),
    default: undefined,
  },
  // Seller-first driver assignment. Absent on orders that use admin or automatic dispatch.
  assignment: {
    type: new mongoose.Schema(
      {
        state: {
          type: String,
          enum: [
            'AWAITING_ESTIMATE',
            'PERSONAL_WINDOW',
            'PERSONAL_ASSIGNMENT_EXPIRED',
            'PERSONAL_ASSIGNED',
            'BROADCASTING',
            'BROADCAST_FAILED',
            'DRIVER_ASSIGNED',
          ],
        },
        // Set by the seller; the deadline is always worked out on the server.
        estimatedMinutes: Number,
        estimateSetAt: Date,
        personalDeadlineAt: Date,
        driverType: { type: String, enum: ['personal', 'independent'] },
        broadcastCount: { type: Number, default: 0 },
        escalated: { type: Boolean, default: false },
      },
      { _id: false },
    ),
    default: undefined,
  },
  // The customer's live position, shared with the driver during a trip.
  liveLocation: {
    type: new mongoose.Schema({ lat: Number, lng: Number, accuracy: Number, at: Date }, { _id: false }),
    default: undefined,
  },
  // When the partner shop got the clothes, and when it gave them to the delivery driver.
  shopReceivedAt: Date,
  shopHandedAt: Date,
  // The shop takes the order back to the customer itself.
  shopDelivers: Boolean,
  // Cash on delivery the shop collected, taken off what it is owed.
  shopCash: Number,
  shopOtpAttempts: Number,
  shopOtpLockedUntil: Date,
  // Why the shop turned the order down.
  cancelReason: String,
  // Set once the shop has been paid for this order.
  shopPayout: { type: mongoose.Schema.Types.ObjectId, ref: 'ShopPayout', default: null },
  service: { type: String, required: true },
  pieces: { type: Number, required: true },
  items: [itemSchema],
  subtotal: { type: Number, required: true },
  eligibleAmount: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  discountedServiceAmount: { type: Number },
  offerCode: String,
  offerSnapshot: { type: offerSnapshotSchema, default: null },
  platformFee: { type: Number, default: 0 },
  pickupFee: { type: Number, default: 0 },
  pickupDiscount: { type: Number, default: 0 },
  deliveryFee: { type: Number, default: 0 },
  deliveryDiscount: { type: Number, default: 0 },
  tax: { type: Number, default: 0 }, // all GST on the order
  gst: gstSchema,
  roundOff: { type: Number, default: 0 },
  total: { type: Number, required: true },
  walletDeduction: { type: Number, default: 0 },
  finalPayable: { type: Number },
  invoice: {
    type: new mongoose.Schema({ number: String, issuedAt: Date }, { _id: false }),
    default: null,
  },
  payment: {
    method: { type: String, enum: ['online', 'cod', 'wallet'], required: true },
    paid: { type: Boolean, default: false },
    walletPaid: { type: Number, default: 0 },
    gatewayPaid: { type: Number, default: 0 },
    gatewayOrderId: { type: String, default: '' },
    gatewayPaymentId: { type: String, default: '' },
  },
  instructions: { type: String, default: '' },
  pickupSlot: { type: String, default: '14-16' }, // slot id from the settings
  pickupOtp: { type: String, required: true },
  deliveryOtp: { type: String, required: true },
  stage: { type: Number, min: 0, max: 6, default: 0 },
  cancelled: { type: Boolean, default: false },
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver', default: null },
  driverName: { type: String, default: '' },
  refunded: { type: Number, default: 0 },
  refundRequest: {
    type: new mongoose.Schema({ reason: String, requestedAt: Date }, { _id: false }),
    default: null,
  },
  pickupDay: String, // "YYYY-MM-DD", chosen by the customer
  deliveryDay: String,
  stageTimes: [new mongoose.Schema({ stage: Number, at: Date }, { _id: false })],
  placedAt: { type: Date, required: true, index: true },
  deliveredAt: Date,
  // The state last announced by push notification.
  pushedState: String,
  demo: Boolean,
});

// Records when each stage was reached, for the customer's timeline.
orderSchema.pre('save', function recordStage() {
  if (this.isNew || this.isModified('stage')) {
    this.stageTimes.push({ stage: this.stage, at: new Date() });
  }
});

// A booking at a partner shop starts seller-first assignment. Older orders and
// general bookings keep admin and automatic dispatch.
orderSchema.pre('save', function openAssignment() {
  if (this.isNew && this.shop?.id && !this.assignment?.state) {
    this.assignment = { state: 'AWAITING_ESTIMATE', broadcastCount: 0 };
  }
});

/** The shop's own steps, which happen inside a stage. Null if there is none to show. */
function shopStatus(order) {
  if (order.cancelled) return null;
  if (order.stage === STAGE.PICKED_UP && order.shopReceivedAt) return 'Received by shop';
  const leaving = order.stage === STAGE.READY || order.stage === STAGE.OUT_FOR_DELIVERY;
  if (leaving && order.shopHandedAt && !order.shopDelivers) return 'Handed to delivery driver';
  return null;
}

module.exports = { Order: mongoose.model('Order', orderSchema), STAGES, STAGE, shopStatus };
