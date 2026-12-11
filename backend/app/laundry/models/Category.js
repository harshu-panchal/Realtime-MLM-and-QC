import mongoose from 'mongoose';

const CATEGORY_STATUSES = ['active', 'inactive'];

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    nameLower: { type: String, required: true, lowercase: true, trim: true, unique: true },
    slug: { type: String, required: true, lowercase: true, trim: true, unique: true },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    image: { type: String, default: '' },
    status: { type: String, enum: CATEGORY_STATUSES, default: 'active', index: true },
    displayOrder: { type: Number, default: 0, min: 0, max: 10000 },
    createdBy: { type: String, trim: true, default: '' },
  },
  { timestamps: true },
);

categorySchema.index({ status: 1, displayOrder: 1, name: 1 });

categorySchema.pre('validate', function syncLowerName() {
  if (this.name) {
    this.nameLower = String(this.name).trim().toLowerCase();
  }
});

export const Category = mongoose.model('LaundryCategory', categorySchema, 'laundry_categories');
export { CATEGORY_STATUSES };
