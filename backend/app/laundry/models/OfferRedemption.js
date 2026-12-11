import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const REDEMPTION_STATUSES = ['reserved', 'redeemed', 'released', 'expired', 'reversed'];

const offerRedemptionSchema = new mongoose.Schema(
  {
    offer: { type: ObjectId, ref: 'LaundryOffer', required: true, index: true },
    offerCode: { type: String, default: '', uppercase: true, index: true },
    offerName: { type: String, default: '' },
    offerType: { type: String, default: '' },
    customer: { type: ObjectId, ref: 'LaundryCustomer', required: true, index: true },
    bookingId: { type: ObjectId, ref: 'LaundryOrder', default: null, index: true },
    orderCode: { type: String, default: '', index: true },
    paymentSession: { type: ObjectId, ref: 'LaundryPaymentSession', default: null, index: true },
    customerSlot: { type: Number, default: undefined },
    originalSubtotal: { type: Number, required: true, min: 0 },
    eligibleAmount: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, required: true, min: 0 },
    deliveryDiscount: { type: Number, default: 0, min: 0 },
    pickupDiscount: { type: Number, default: 0, min: 0 },
    finalPayable: { type: Number, default: 0, min: 0 },
    eligibleServiceIds: [{ type: ObjectId, ref: 'LaundryService' }],
    eligibleCategories: [{ type: String }],
    status: { type: String, enum: REDEMPTION_STATUSES, default: 'reserved', index: true },
    paymentMethod: { type: String, enum: ['online', 'cod', 'wallet'], required: true },
    reservedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, default: null, index: true },
    redeemedAt: { type: Date, default: null, index: true },
    releasedAt: { type: Date, default: null },
    reversedAt: { type: Date, default: null },
    reversalReason: { type: String, default: '' },
  },
  { timestamps: true },
);

offerRedemptionSchema.index({ offer: 1, customer: 1, status: 1 });
offerRedemptionSchema.index({ status: 1, expiresAt: 1 });
// Guarantees per-customer usage limits under concurrent checkouts.
offerRedemptionSchema.index(
  { offer: 1, customer: 1, customerSlot: 1 },
  {
    name: 'offer_customer_slot_active',
    unique: true,
    partialFilterExpression: {
      status: { $in: ['reserved', 'redeemed'] },
      customerSlot: { $type: 'number' },
    },
  },
);
// Prevents duplicate redemption on the same order.
offerRedemptionSchema.index(
  { orderCode: 1, offer: 1 },
  {
    name: 'order_offer_unique_active',
    unique: true,
    partialFilterExpression: {
      orderCode: { $type: 'string', $gt: '' },
      status: { $in: ['reserved', 'redeemed'] },
    },
  },
);

const OfferRedemption =
  mongoose.models.LaundryOfferRedemption || mongoose.model('LaundryOfferRedemption', offerRedemptionSchema, 'laundry_offerredemptions');

export { OfferRedemption, REDEMPTION_STATUSES };
