import mongoose from 'mongoose';

/**
 * A shop's ask to be paid everything the platform currently owes it. The
 * admin approves or rejects it; approving pays the shop through the existing
 * shopEarnings.payShop flow and records the resulting ShopPayout here too.
 */
const schema = new mongoose.Schema({
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryShop', required: true, index: true },
  amount: { type: Number, required: true },
  orders: { type: Number, required: true },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  requestedAt: { type: Date, required: true, default: Date.now },
  decidedAt: { type: Date, default: null },
  decidedBy: { type: String, default: null },
  payout: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryShopPayout', default: null },
});

export const ShopPayoutRequest = mongoose.model('LaundryShopPayoutRequest', schema, 'laundry_shoppayoutrequests');
