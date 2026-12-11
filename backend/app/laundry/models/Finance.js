import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;
const customerRef = { type: ObjectId, ref: 'LaundryCustomer', required: true, index: true };

const walletTransactionSchema = new mongoose.Schema({
  customer: customerRef,
  type: { type: String, enum: ['earning', 'spent', 'refund'], required: true },
  title: { type: String, required: true },
  detail: { type: String, default: '' },
  amount: { type: Number, required: true },
  at: { type: Date, required: true },
  demo: Boolean,
});

const withdrawalSchema = new mongoose.Schema({
  customer: customerRef,
  amount: { type: Number, required: true, min: 1 },
  payTo: {
    method: { type: String, enum: ['upi', 'bank'], required: true },
    account: { type: String, required: true }, // UPI id, or the last 4 digits of a bank account
  },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  requestedAt: { type: Date, required: true },
  decidedAt: Date,
  demo: Boolean,
});

const commissionSchema = new mongoose.Schema({
  earner: customerRef,
  source: { type: ObjectId, ref: 'LaundryCustomer', required: true },
  level: { type: Number, required: true },
  orderCode: { type: String, required: true },
  amount: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['pending', 'approved'], default: 'pending' },
  createdAt: { type: Date, required: true },
  approvedAt: Date,
  pushed: Boolean,
  demo: Boolean,
});
// An order pays each member at most once.
commissionSchema.index({ orderCode: 1, earner: 1 }, { unique: true });

const refundSchema = new mongoose.Schema({
  orderCode: { type: String, required: true },
  customer: customerRef,
  amount: { type: Number, required: true, min: 1 },
  reason: { type: String, required: true },
  at: { type: Date, required: true },
  demo: Boolean,
});

const broadcastSchema = new mongoose.Schema({
  audience: { type: String, required: true },
  recipients: { type: Number, required: true },
  title: { type: String, required: true },
  message: { type: String, required: true },
  at: { type: Date, required: true },
  demo: Boolean,
});

export const WalletTransaction = mongoose.model('LaundryWalletTransaction', walletTransactionSchema, 'laundry_wallettransactions');
export const Withdrawal = mongoose.model('LaundryWithdrawal', withdrawalSchema, 'laundry_withdrawals');
export const Commission = mongoose.model('LaundryCommission', commissionSchema, 'laundry_commissions');
export const Refund = mongoose.model('LaundryRefund', refundSchema, 'laundry_refunds');
export const Broadcast = mongoose.model('LaundryBroadcast', broadcastSchema, 'laundry_broadcasts');
