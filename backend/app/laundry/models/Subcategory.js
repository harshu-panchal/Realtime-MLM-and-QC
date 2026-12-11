import mongoose from 'mongoose';
import { CATEGORY_STATUSES } from './Category.js';

const subcategorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    nameLower: { type: String, required: true, lowercase: true, trim: true },
    slug: { type: String, required: true, lowercase: true, trim: true },
    categoryId: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryCategory', required: true, index: true },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    image: { type: String, default: '' },
    status: { type: String, enum: CATEGORY_STATUSES, default: 'active', index: true },
    displayOrder: { type: Number, default: 0, min: 0, max: 10000 },
    createdBy: { type: String, trim: true, default: '' },
  },
  { timestamps: true },
);

subcategorySchema.index({ categoryId: 1, nameLower: 1 }, { unique: true });
subcategorySchema.index({ categoryId: 1, slug: 1 }, { unique: true });
subcategorySchema.index({ categoryId: 1, status: 1, displayOrder: 1, name: 1 });

subcategorySchema.pre('validate', function syncLowerName() {
  if (this.name) {
    this.nameLower = String(this.name).trim().toLowerCase();
  }
});

export const Subcategory = mongoose.model('LaundrySubcategory', subcategorySchema, 'laundry_subcategories');
