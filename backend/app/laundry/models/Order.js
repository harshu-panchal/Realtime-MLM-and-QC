import mongoose from 'mongoose';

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
    serviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryService' },
    name: String,
    category: String,
    categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryCategory', default: null },
    categoryName: String,
    subcategoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundrySubcategory', default: null },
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

const addOnSchema = new mongoose.Schema(
  {
    serviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryService' },
    name: String,
    unit: String,
    qty: Number,
    price: Number,
    amount: Number,
    addedBy: { type: String, enum: ['driver', 'customer'] },
    addedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const offerSnapshotSchema = new mongoose.Schema(
  {
    offerId: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryOffer', default: null },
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
    redemptionId: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryOfferRedemption', default: null },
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

// How the clothes reach the shop, and how they come back. Orders placed before
// the customer could choose have neither, and are treated as seller pickup and
// seller delivery: see services/logistics.js `methodsOf`.
const PICKUP_METHODS = ['SELF_DROP_OFF', 'SELLER_PICKUP'];
const RETURN_METHODS = ['SELF_COLLECTION', 'SELLER_DELIVERY'];

const pointSchema = new mongoose.Schema({ lat: Number, lng: Number }, { _id: false });

// One leg of the booking as it was confirmed. Only facts are stored; the leg's
// status is worked out from these and the order's stage (logistics.legStatus).
const legSchema = new mongoose.Schema(
  {
    method: String,
    // The customer's address for a seller trip; empty for a self-service leg.
    address: String,
    area: String,
    location: pointSchema,
    // Where the customer goes for a self-service leg, as it was when booked.
    shopAddress: String,
    shopLocation: pointSchema,
    day: String, // "YYYY-MM-DD"
    slotId: String,
    slotLabel: String,
    scheduledAt: Date, // the start of the slot
    windowEndAt: Date, // the end of the slot
    // What this leg costs the customer now, before GST. The booking's own
    // pickupFee and deliveryFee stay as charged; changes are in `adjustments`.
    fee: { type: Number, default: 0 },
    // How `fee` was worked out, fixed when the booking was placed: the rate
    // card used and the distance it was applied to. Null while fees are ₹0.
    feeBreakdown: {
      type: new mongoose.Schema(
        { baseFee: Number, includedKm: Number, perKmAfter: Number, distanceKm: Number },
        { _id: false },
      ),
      default: undefined,
    },
    // The physical hand-over: when, who confirmed it, and what was counted.
    handoverAt: Date,
    handoverBy: { type: String, enum: ['seller', 'driver', 'customer'] },
    countedPieces: Number,
    note: String,
    sellerConfirmedAt: Date,
    customerConfirmedAt: Date,
    // Set when the order became ready for this return leg.
    readyAt: Date,
    // Set when laundry finishes processing and awaits customer return choice.
    choicePending: Boolean,
    choiceRequestedAt: Date,
    choiceConfirmedAt: Date,
    // The shop's preparation time after ready, as it was when booked.
    prepMinutes: Number,
    // Each reminder or no-show is announced once; these are the claims.
    reminderAt: Date,
    missedAt: Date,
  },
  { _id: false },
);

// A request to change how one leg happens. Never applied without the other side's
// approval, except a customer's change before the shop has started on the order.
const changeSchema = new mongoose.Schema({
  leg: { type: String, enum: ['pickup', 'return'], required: true },
  fromMethod: String,
  toMethod: String,
  slotId: String,
  address: { type: new mongoose.Schema({ line: String, area: String, location: pointSchema }, { _id: false }) },
  requestedBy: { type: String, enum: ['customer', 'seller', 'admin'], required: true },
  status: { type: String, enum: ['pending', 'applied', 'rejected', 'cancelled'], default: 'pending' },
  feeBefore: Number,
  feeAfter: Number,
  // What the customer pays extra (positive) or gets back (negative), GST included.
  amount: { type: Number, default: 0 },
  reason: { type: String, default: '' },
  requestedAt: { type: Date, default: Date.now },
  decidedAt: Date,
  decidedBy: String,
  decisionNote: String,
});

// A charge added or taken off after booking. The original bill is never rewritten.
const adjustmentSchema = new mongoose.Schema(
  {
    leg: String,
    reason: String,
    fee: Number, // change before GST
    gst: Number,
    amount: Number, // with GST, whole rupees
    settledBy: { type: String, enum: ['wallet_refund', 'cash_due', 'cash_credit'] },
    at: Date,
  },
  { _id: false },
);

const ASSIGNMENT_STATES = [
  'AWAITING_ESTIMATE',
  'PERSONAL_WINDOW',
  'PERSONAL_ASSIGNMENT_EXPIRED',
  'PERSONAL_ASSIGNED',
  'BROADCASTING',
  'BROADCAST_FAILED',
  'DRIVER_ASSIGNED',
];

const assignmentSchema = new mongoose.Schema(
  {
    state: { type: String, enum: ASSIGNMENT_STATES },
    // Set by the seller; the deadline is always worked out on the server.
    estimatedMinutes: Number,
    estimateSetAt: Date,
    personalDeadlineAt: Date,
    driverType: { type: String, enum: ['personal', 'independent'] },
    broadcastCount: { type: Number, default: 0 },
    escalated: { type: Boolean, default: false },
  },
  { _id: false },
);

const orderSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryCustomer', required: true, index: true },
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
  // Seller-first driver assignment of the pickup. Absent on orders that use admin
  // or automatic dispatch, and on self drop-off.
  assignment: { type: assignmentSchema, default: undefined },
  // The same for the trip back to the customer, opened when the order is ready.
  // Absent on self collection and on orders from before this existed.
  returnAssignment: { type: assignmentSchema, default: undefined },
  pickupMethod: { type: String, enum: PICKUP_METHODS },
  returnMethod: { type: String, enum: RETURN_METHODS },
  pickupDetails: { type: legSchema, default: undefined },
  returnDetails: { type: legSchema, default: undefined },
  // The time picked for the return leg, a slot id from the settings.
  returnSlot: String,
  // The shop's first action on the booking: from then on a change needs its approval.
  sellerAcceptedAt: Date,
  qualityCheckedAt: Date,
  changes: { type: [changeSchema], default: undefined },
  adjustments: { type: [adjustmentSchema], default: undefined },
  // Owed by the customer (positive) or owed to them (negative) at the last hand-over.
  balanceDue: { type: Number, default: 0 },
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
  shopPayout: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryShopPayout', default: null },
  service: { type: String, required: true },
  pieces: { type: Number, required: true },
  items: [itemSchema],
  addOns: { type: [addOnSchema], default: [] },
  batchId: { type: String, default: undefined, index: true },
  batchIndex: Number,
  batchTotal: Number,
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
    method: { type: String, enum: ['online', 'cod', 'wallet', 'rewardWallet'], required: true },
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
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryDriver', default: null },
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
// general bookings keep admin and automatic dispatch. A customer bringing the
// clothes in needs no pickup driver.
orderSchema.pre('save', function openAssignment() {
  if (this.isNew && this.shop?.id && !this.assignment?.state && this.pickupMethod !== 'SELF_DROP_OFF') {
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

orderSchema.index({ pickupMethod: 1, stage: 1, cancelled: 1 });
orderSchema.index({ returnMethod: 1, stage: 1, cancelled: 1 });

export const Order = mongoose.model('LaundryOrder', orderSchema, 'laundry_orders');
export { STAGES, STAGE, shopStatus, PICKUP_METHODS, RETURN_METHODS, ASSIGNMENT_STATES };
