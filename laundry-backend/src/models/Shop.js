const mongoose = require('mongoose');

const { PRICING_MODELS, SERVICE_CATEGORIES } = require('./Catalog');

// What a shop uploads to be verified.
const SHOP_DOCUMENTS = {
  ownerId: 'Owner ID proof (Aadhaar, PAN or similar)',
  shopPhoto: 'Photo of the shop front',
  registration: 'Business registration or GST certificate',
};
const REQUIRED_DOCUMENTS = ['ownerId', 'shopPhoto'];

const documentSchema = new mongoose.Schema({ file: String, uploadedAt: Date }, { _id: false });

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

const shopSchema = new mongoose.Schema(
  {
    // The login. One number owns one shop.
    phone: { type: String, required: true, unique: true },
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
    submittedAt: Date,
    decidedAt: Date,
    decidedBy: String,
  },
  { timestamps: true },
);

const sessionSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true },
  shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

module.exports = {
  SHOP_DOCUMENTS,
  REQUIRED_DOCUMENTS,
  Shop: mongoose.model('Shop', shopSchema),
  ShopSession: mongoose.model('ShopSession', sessionSchema),
};
