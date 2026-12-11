import mongoose from 'mongoose';

const sessionSchema = new mongoose.Schema({
  // Only a hash is stored, so a database leak does not expose usable tokens.
  tokenHash: { type: String, required: true, unique: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryCustomer', required: true, index: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const CustomerSession = mongoose.model('LaundryCustomerSession', sessionSchema, 'laundry_customersessions');
