const mongoose = require('mongoose');

/** A record that a driver was paid. The money itself is sent outside the app. */
const payoutSchema = new mongoose.Schema({
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver', required: true, index: true },
  jobs: { type: Number, required: true },
  gross: { type: Number, required: true },
  commission: { type: Number, required: true },
  commissionGst: { type: Number, required: true },
  incentives: { type: Number, required: true },
  amount: { type: Number, required: true },
  reference: { type: String, required: true },
  paidBy: { type: String, required: true },
  at: { type: Date, required: true, index: true },
});

module.exports = { DriverPayout: mongoose.model('DriverPayout', payoutSchema) };
