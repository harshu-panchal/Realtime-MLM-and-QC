const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

const paymentSessionSchema = new mongoose.Schema(
  {
    gatewayOrderId: { type: String, required: true, unique: true },
    gatewayPaymentId: { type: String, default: '' },
    customer: { type: ObjectId, ref: 'Customer', required: true, index: true },
    status: {
      type: String,
      enum: ['pending', 'succeeded', 'failed', 'expired'],
      default: 'pending',
      index: true,
    },
    amount: { type: Number, required: true, min: 0 },
    walletDeduction: { type: Number, default: 0, min: 0 },
    walletRefunded: { type: Boolean, default: false },
    currency: { type: String, default: 'INR' },
    orderDraft: { type: mongoose.Schema.Types.Mixed, required: true },
    offerId: { type: ObjectId, ref: 'Offer', default: null },
    offerCode: { type: String, default: '' },
    redemptionId: { type: ObjectId, ref: 'OfferRedemption', default: null },
    orderId: { type: ObjectId, ref: 'Order', default: null },
    orderCode: { type: String, default: '' },
    failureReason: { type: String, default: '' },
    expiresAt: { type: Date, required: true, index: true },
    verifiedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

paymentSessionSchema.index({ status: 1, expiresAt: 1 });
paymentSessionSchema.index({ customer: 1, createdAt: -1 });

const PaymentSession =
  mongoose.models.PaymentSession || mongoose.model('PaymentSession', paymentSessionSchema);

module.exports = { PaymentSession };
