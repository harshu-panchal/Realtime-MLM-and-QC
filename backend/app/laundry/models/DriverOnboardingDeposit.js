import mongoose from 'mongoose';

/**
 * A driver's manual bank-transfer payment of the one-time onboarding fee: the
 * driver transfers the fee to the company account, uploads the receipt and
 * enters the UTR. The request stays pending until admin checks the company
 * bank account and approves (clearing the driver's onboarding fee so they can
 * go online) or rejects it.
 */
export const DEPOSIT_STATUS = { PENDING: 'pending', APPROVED: 'approved', REJECTED: 'rejected' };

const historySchema = new mongoose.Schema(
  {
    action: { type: String, enum: ['submitted', 'approved', 'rejected'], required: true },
    by: { type: String, default: '' },
    note: { type: String, trim: true, default: '' },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const schema = new mongoose.Schema(
  {
    driver: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryDriver', required: true, index: true },
    amount: { type: Number, required: true, min: 1 },
    utr: { type: String, required: true, trim: true, uppercase: true },
    // Set while pending or approved; cleared on rejection so the same UTR can be submitted again.
    utrLock: { type: String, default: undefined },
    receipt: { type: String, required: true },
    status: { type: String, enum: Object.values(DEPOSIT_STATUS), default: DEPOSIT_STATUS.PENDING, index: true },
    adminNote: { type: String, trim: true, default: '' },
    reviewedBy: { type: String, default: '' },
    reviewedAt: { type: Date, default: null },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true },
);

schema.index(
  { utrLock: 1 },
  { unique: true, partialFilterExpression: { utrLock: { $type: 'string' } }, name: 'uniq_active_driver_deposit_utr' },
);
schema.index({ driver: 1, createdAt: -1 });

export const DriverOnboardingDeposit = mongoose.model(
  'LaundryDriverOnboardingDeposit',
  schema,
  'laundry_driveronboardingdeposits',
);
