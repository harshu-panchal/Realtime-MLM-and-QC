const mongoose = require('mongoose');

/** A record that a shop was paid. The money itself is sent outside the app. */
const shopPayoutSchema = new mongoose.Schema({
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
  orders: { type: Number, required: true },
  gross: { type: Number, required: true },
  commission: { type: Number, required: true },
  commissionGst: { type: Number, required: true },
  cash: { type: Number, default: 0 },
  // Paid directly to the shop's own personal driver(s) for online-paid legs
  // in this batch, out of what was otherwise owed to the shop: see
  // services/shopEarnings.onlineDriverPayoutsByOrder.
  driverPaid: { type: Number, default: 0 },
  amount: { type: Number, required: true },
  reference: { type: String, required: true },
  paidBy: { type: String, required: true },
  at: { type: Date, required: true, index: true },
});

module.exports = { ShopPayout: mongoose.model('ShopPayout', shopPayoutSchema) };
