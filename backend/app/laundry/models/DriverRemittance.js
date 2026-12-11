import mongoose from 'mongoose';

/**
 * A broadcast driver's report that they paid the admin, outside the app, the
 * COD cash left over after keeping their own trip pay (see
 * services/driverEarnings.settleCashCollection and
 * services/driverStats.UNDEPOSITED_CASH). The admin confirms or rejects after
 * checking the reference; confirming marks that driver's currently-owed jobs
 * deposited (services/driverRemittance.confirmRemittance).
 */
const schema = new mongoose.Schema({
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryDriver', required: true, index: true },
  amount: { type: Number, required: true },
  jobs: { type: Number, required: true },
  reference: { type: String, required: true, trim: true },
  status: { type: String, enum: ['pending', 'confirmed', 'rejected'], default: 'pending', index: true },
  requestedAt: { type: Date, required: true, default: Date.now },
  decidedAt: { type: Date, default: null },
  decidedBy: { type: String, default: null },
});

export const DriverRemittance = mongoose.model('LaundryDriverRemittance', schema, 'laundry_driverremittances');
