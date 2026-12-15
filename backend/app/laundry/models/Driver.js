import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { DOCUMENT_TYPES, ID_TYPES, STATES, view } from '../services/verification.js';

const VEHICLE_TYPES = ['two_wheeler', 'three_wheeler', 'four_wheeler', 'van'];

const documentSchema = new mongoose.Schema(
  {
    // The front photo, and the back where the document has one.
    file: { type: String, required: true },
    backFile: String,
    originalName: String,
    uploadedAt: { type: Date, required: true },
    status: { type: String, enum: ['pending', 'verified', 'rejected'], default: 'pending' },
    idType: { type: String, enum: Object.keys(ID_TYPES) },
    // For Aadhaar only the last four digits are kept.
    number: String,
    expiresOn: String,
    // Licence only: the expiry date an admin last accepted.
    verifiedUntil: String,
    reason: String,
    reviewedAt: Date,
    reviewedBy: String,
  },
  { _id: false },
);

const personalSchema = new mongoose.Schema(
  {
    dob: String,
    address: String,
    city: String,
    pincode: String,
    emergencyPhone: String,
  },
  { _id: false },
);

const verificationSchema = new mongoose.Schema(
  {
    state: { type: String, enum: STATES },
    submittedAt: Date,
    decidedAt: Date,
    decidedBy: String,
    note: String,
    history: [
      new mongoose.Schema({ at: Date, by: String, action: String, note: String }, { _id: false }),
    ],
  },
  { _id: false },
);

const driverSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    phone: { type: String, required: true, unique: true },
    // Set only for a driver a seller created directly with a password, instead
    // of the driver registering themselves by OTP. Never sent to any client.
    password: { type: String, select: false },
    loginMethod: { type: String, enum: ['otp', 'password'], default: 'otp' },
    vehicle: {
      type: { type: String, enum: VEHICLE_TYPES, default: 'two_wheeler' },
      plate: { type: String, default: '' },
    },
    personal: personalSchema,
    documents: Object.fromEntries(Object.keys(DOCUMENT_TYPES).map((type) => [type, documentSchema])),
    verification: verificationSchema,
    // What the driver may do. Progress through verification is in `verification`.
    status: { type: String, enum: ['pending', 'approved', 'blocked'], default: 'pending' },
    online: { type: Boolean, default: false },
    // Why an admin blocked (suspended) the driver.
    blockedReason: { type: String, default: '' },
    // Zones the driver works in. Empty means no zone limit has been set.
    serviceZones: [{ type: mongoose.Schema.Types.ObjectId, ref: 'LaundryZone' }],
    // The driver's own switch for laundry trips.
    laundryEnabled: { type: Boolean, default: true },
    // A one-time onboarding fee, set when an admin first approves the driver
    // (see routes/admin/drivers.js). 'due' blocks going online until paid
    // through Razorpay; 'exempt' covers drivers approved before the fee
    // existed, or while it is set to 0.
    onboardingPayment: {
      type: new mongoose.Schema(
        {
          status: { type: String, enum: ['exempt', 'due', 'paid'], default: 'exempt' },
          amount: { type: Number, default: 0 },
          paidAt: Date,
          reference: String,
        },
        { _id: false },
      ),
      default: () => ({ status: 'exempt', amount: 0 }),
    },
    // The live position, sent by the app while the driver is online.
    location: {
      type: new mongoose.Schema(
        { lat: Number, lng: Number, accuracy: Number, at: Date },
        { _id: false },
      ),
      default: undefined,
    },
    // Last auto-fetched account location (kept even when offline or awaiting approval).
    currentLocation: {
      type: new mongoose.Schema(
        {
          lat: Number,
          lng: Number,
          accuracy: Number,
          address: String,
          area: String,
          city: String,
          pincode: String,
          zone: String,
          at: Date,
        },
        { _id: false },
      ),
      default: undefined,
    },
  },
  { timestamps: true },
);

driverSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password') || !this.password) return;
  this.password = await bcrypt.hash(this.password, await bcrypt.genSalt(10));
});

driverSchema.methods.comparePassword = function comparePassword(candidate) {
  return this.password ? bcrypt.compare(candidate, this.password) : Promise.resolve(false);
};

/** The driver as the app sees it. Stored file paths are never sent out. */
driverSchema.methods.toClient = function toClient() {
  return {
    id: this.id,
    name: this.name,
    phone: this.phone,
    status: this.status,
    online: this.online,
    serviceZones: this.serviceZones.map(String),
    laundryEnabled: this.laundryEnabled,
    onboardingPayment: { status: this.onboardingPayment?.status ?? 'exempt', amount: this.onboardingPayment?.amount ?? 0 },
    vehicle: { type: this.vehicle.type, plate: this.vehicle.plate },
    currentLocation:
      this.currentLocation?.lat === undefined
        ? null
        : {
            lat: this.currentLocation.lat,
            lng: this.currentLocation.lng,
            address: this.currentLocation.address ?? '',
            area: this.currentLocation.area ?? '',
            city: this.currentLocation.city ?? '',
            pincode: this.currentLocation.pincode ?? '',
            zone: this.currentLocation.zone ?? '',
            at: this.currentLocation.at ?? null,
          },
    ...view(this),
  };
};

export const Driver = mongoose.model('LaundryDriver', driverSchema, 'laundry_drivers');
export { DOCUMENT_TYPES, VEHICLE_TYPES };
