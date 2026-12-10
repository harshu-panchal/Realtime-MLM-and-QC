import mongoose from 'mongoose';

const incentiveSchema = new mongoose.Schema({
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryDriver', required: true, index: true },
  title: { type: String, required: true },
  amount: { type: Number, required: true },
  awardedAt: { type: Date, required: true },
  payoutId: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryDriverPayout', default: null },
});

export const Incentive = mongoose.model('LaundryDriverIncentive', incentiveSchema, 'laundry_driverincentives');
