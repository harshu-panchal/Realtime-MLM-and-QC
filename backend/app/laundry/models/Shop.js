import mongoose from 'mongoose';
import bcrypt from 'bcrypt';

import { PRICING_MODELS, SERVICE_CATEGORIES } from './Catalog.js';

// What a shop uploads to be verified.
const SHOP_DOCUMENTS = {
  ownerId: 'Owner ID proof (Aadhaar, PAN or similar)',
  shopPhoto: 'Photo of the shop front',
  registration: 'Business registration or GST certificate',
  shopActLicence: 'Shop Act licence',
  msmeCertificate: 'MSME certificate (Udyam registration certificate)',
};
const REQUIRED_DOCUMENTS = ['ownerId', 'shopPhoto'];

const documentSchema = new mongoose.Schema({ file: String, uploadedAt: Date }, { _id: false });

// Base fee + a stretch of included distance + a rate for whatever is beyond
// it. Mirrors Settings.billing.customerFee/driverPayout, but these rates are
// what the seller pays their own drivers, never charged to the customer.
const tieredFeeSchema = new mongoose.Schema(
  {
    baseFee: { type: Number, default: 0, min: 0, max: 10000 },
    includedKm: { type: Number, default: 0, min: 0, max: 100 },
    perKmAfter: { type: Number, default: 0, min: 0, max: 1000 },
  },
  { _id: false },
);

// What the seller pays their own drivers, and how long their own drivers get
// priority before a booking is broadcast to independent drivers.
const driverPricingSchema = new mongoose.Schema(
  {
    pickup: { type: tieredFeeSchema, default: () => ({}) },
    delivery: { type: tieredFeeSchema, default: () => ({}) },
    // Null: the platform's default (Settings.assignment.personalOfferMinutes).
    priorityWaitMinutes: { type: Number, default: null, min: 1, max: 240 },
    updatedAt: Date,
  },
  { _id: false },
);

// draft: registered, details not sent yet. Only approved shops are shown to customers.
const SHOP_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'blocked'];

const itemSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  pricingModel: { type: String, enum: Object.keys(PRICING_MODELS), required: true },
  price: { type: Number, required: true, min: 1 },
  available: { type: Boolean, default: true },
});

const categorySchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 40 },
  // The general service type this is, which offers are targeted by.
  type: { type: String, enum: Object.keys(SERVICE_CATEGORIES) },
  // Days from pickup to delivery.
  days: { type: Number, default: 2, min: 1, max: 14 },
  items: [itemSchema],
});

// When the shop is open on one day of the week (0 is Sunday), India time.
const hoursSchema = new mongoose.Schema(
  {
    day: { type: Number, min: 0, max: 6, required: true },
    closed: { type: Boolean, default: false },
    open: { type: String, default: '09:00' },
    close: { type: String, default: '21:00' },
  },
  { _id: false },
);

// How customers may send and get back their clothes at this shop. A shop that
// never saved these offers every option the admin allows, at the platform's fees.
const logisticsSchema = new mongoose.Schema(
  {
    selfDropOff: { type: Boolean, default: true },
    sellerPickup: { type: Boolean, default: true },
    selfCollection: { type: Boolean, default: true },
    sellerDelivery: { type: Boolean, default: true },
    // Empty: open whenever a platform slot is open.
    hours: { type: [hoursSchema], default: [] },
    // Platform slot ids. Empty: every open slot inside the opening hours.
    dropOffSlots: { type: [String], default: [] },
    collectionSlots: { type: [String], default: [] },
    // Zones besides the shop's own where it picks up or delivers.
    pickupZones: [{ type: mongoose.Schema.Types.ObjectId, ref: 'LaundryZone' }],
    deliveryZones: [{ type: mongoose.Schema.Types.ObjectId, ref: 'LaundryZone' }],
    // null: the platform's fee.
    pickupFee: { type: Number, default: null, min: 0, max: 10000 },
    returnFee: { type: Number, default: null, min: 0, max: 10000 },
    // How long before a slot the shop needs a booking.
    pickupPrepMinutes: { type: Number, default: 0, min: 0, max: 2880 },
    // How long after the clothes are ready the shop needs before they go back.
    returnPrepMinutes: { type: Number, default: 0, min: 0, max: 2880 },
    collectionInstructions: { type: String, default: '', maxlength: 300 },
    updatedAt: Date,
  },
  { _id: false },
);

const shopSchema = new mongoose.Schema(
  {
    // The login. One number owns one shop.
    phone: { type: String, required: true, unique: true },
    // Set at registration, verified by OTP once; every login after uses this,
    // never sent to any client. Absent on a shop made directly (e.g. a test
    // fixture) rather than through /auth/register.
    password: { type: String, select: false },
    ownerName: { type: String, required: true, trim: true, maxlength: 60 },
    name: { type: String, trim: true, maxlength: 60, default: '' },
    address: { type: String, trim: true, maxlength: 200, default: '' },
    gstin: { type: String, trim: true, maxlength: 15, default: '' },
    // The shop's map pin, which decides its zone.
    location: { type: new mongoose.Schema({ lat: Number, lng: Number }, { _id: false }) },
    status: { type: String, enum: SHOP_STATUSES, default: 'draft', index: true },
    // Why the admin rejected or blocked the shop.
    note: { type: String, default: '' },
    // The owner's own switch for taking orders.
    open: { type: Boolean, default: true },
    // The shop's profile picture, shown to customers.
    photo: String,
    categories: [categorySchema],
    documents: Object.fromEntries(Object.keys(SHOP_DOCUMENTS).map((type) => [type, documentSchema])),
    // The platform's share in percent. null follows the general rate.
    commissionRate: { type: Number, default: null, min: 0, max: 100 },
    // Where payouts are sent.
    payTo: { type: new mongoose.Schema({ method: String, account: String }, { _id: false }), default: undefined },
    logistics: { type: logisticsSchema, default: () => ({}) },
    driverPricing: { type: driverPricingSchema, default: () => ({}) },
    // Set automatically once this shop's outstanding commission reaches the
    // admin's settlement threshold; blocks new bookings until it pays down.
    commissionHold: { type: Boolean, default: false },
    // Set once outstanding commission reaches the admin's softer warn
    // threshold, below the hold threshold above: shown to the shop so it can
    // settle up before it is actually blocked. Never true while commissionHold
    // is also true — hold is the stricter state.
    commissionWarn: { type: Boolean, default: false },
    submittedAt: Date,
    decidedAt: Date,
    decidedBy: String,
  },
  { timestamps: true },
);

shopSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, await bcrypt.genSalt(10));
});

shopSchema.methods.comparePassword = function comparePassword(candidate) {
  return this.password ? bcrypt.compare(candidate, this.password) : Promise.resolve(false);
};

const sessionSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true },
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryShop', required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const Shop = mongoose.model('LaundryShop', shopSchema, 'laundry_shops');
export const ShopSession = mongoose.model('LaundryShopSession', sessionSchema, 'laundry_shopsessions');
export { SHOP_DOCUMENTS, REQUIRED_DOCUMENTS };
