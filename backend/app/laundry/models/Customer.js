import mongoose from 'mongoose';

const addressSchema = new mongoose.Schema({
  label: { type: String, required: true },
  line: { type: String, required: true },
  area: { type: String, required: true },
  location: { type: new mongoose.Schema({ lat: Number, lng: Number }, { _id: false }) },
});

const customerSchema = new mongoose.Schema({
  addresses: [addressSchema],
  defaultAddress: { type: mongoose.Schema.Types.ObjectId, default: null },
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, unique: true },
  photo: { type: String, default: '' }, // a small JPEG as a data URL
  referralCode: { type: String, required: true, unique: true },
  sponsor: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryCustomer', default: null, index: true },
  status: { type: String, enum: ['active', 'blocked'], default: 'active' },
  walletBalance: { type: Number, default: 0 },
  // Referral/MLM commission earnings, kept separate from deposited money.
  rewardWalletBalance: { type: Number, default: 0 },
  currentLocation: {
    type: new mongoose.Schema(
      { lat: Number, lng: Number, accuracy: Number, line: String, area: String, at: Date },
      { _id: false },
    ),
    default: undefined,
  },
  joinedAt: { type: Date, required: true, index: true },
  checkoutLockAt: { type: Date, default: null },
  pushed: Boolean, // the sponsor was told of this signup
  demo: Boolean,
});

export const Customer = mongoose.model('LaundryCustomer', customerSchema, 'laundry_customers');
