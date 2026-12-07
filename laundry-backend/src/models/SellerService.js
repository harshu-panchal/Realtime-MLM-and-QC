const mongoose = require('mongoose');
const { PRICING_MODELS } = require('./Catalog');

const SERVICE_STATUSES = ['active', 'inactive'];

const legacySourceSchema = new mongoose.Schema(
  {
    shopCategoryId: mongoose.Schema.Types.ObjectId,
    shopCategoryName: String,
    shopCategoryType: String,
    legacyItemId: mongoose.Schema.Types.ObjectId,
  },
  { _id: false },
);

const sellerServiceSchema = new mongoose.Schema(
  {
    sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
    subcategoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subcategory', required: true, index: true },
    itemName: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    itemNameLower: { type: String, required: true, lowercase: true, trim: true },
    price: {
      type: Number,
      required: true,
      validate: {
        validator: (value) => Number.isFinite(value) && value > 0 && value <= 100000,
        message: 'Price must be greater than zero',
      },
    },
    status: { type: String, enum: SERVICE_STATUSES, default: 'active', index: true },
    // Defaults preserve downstream compatibility with customer checkout, offers, and GST bills.
    pricingModel: { type: String, enum: Object.keys(PRICING_MODELS), default: 'piece' },
    days: { type: Number, default: 2, min: 1, max: 14 },
    legacySource: { type: legacySourceSchema, default: undefined },
  },
  { timestamps: true },
);

sellerServiceSchema.index(
  { sellerId: 1, categoryId: 1, subcategoryId: 1, itemNameLower: 1 },
  { unique: true },
);
sellerServiceSchema.index({ sellerId: 1, status: 1 });

sellerServiceSchema.pre('validate', function syncLowerItemName() {
  if (this.itemName) {
    this.itemNameLower = String(this.itemName).trim().toLowerCase();
  }
});

module.exports = {
  SERVICE_STATUSES,
  SellerService: mongoose.model('SellerService', sellerServiceSchema),
};
