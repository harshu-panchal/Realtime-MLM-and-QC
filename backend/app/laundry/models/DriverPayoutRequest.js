import mongoose from 'mongoose';

/**
 * A driver's ask to be paid everything the platform currently owes them
 * (broadcast-driver trips only; a personal driver's trips are settled by the
 * seller directly and are never owed by the platform). The admin approves or
 * rejects it; approving pays out through the existing driverEarnings.payDriver
 * flow and records the resulting DriverPayout here too.
 */
const schema = new mongoose.Schema({
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryDriver', required: true, index: true },
  amount: { type: Number, required: true },
  jobs: { type: Number, required: true },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  requestedAt: { type: Date, required: true, default: Date.now },
  decidedAt: { type: Date, default: null },
  decidedBy: { type: String, default: null },
  payout: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryDriverPayout', default: null },
});

export const DriverPayoutRequest = mongoose.model('LaundryDriverPayoutRequest', schema, 'laundry_driverpayoutrequests');
