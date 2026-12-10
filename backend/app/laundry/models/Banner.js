import mongoose from 'mongoose';
import { SERVICE_CATEGORIES } from './Catalog.js';

const BANNER_THEMES = { blue: 'Blue', green: 'Green', navy: 'Navy' };
const BANNER_LIMITS = { tag: 30, title: 60, note: 80 };

const bannerSchema = new mongoose.Schema(
  {
    tag: { type: String, default: '', maxlength: BANNER_LIMITS.tag },
    title: { type: String, default: '', maxlength: BANNER_LIMITS.title },
    note: { type: String, default: '', maxlength: BANNER_LIMITS.note },
    theme: { type: String, enum: Object.keys(BANNER_THEMES), required: true },
    // The price list that opens when a customer taps the banner.
    category: { type: String, enum: Object.keys(SERVICE_CATEGORIES), required: true },
    // Path inside the upload folder; empty when the banner has no picture.
    image: { type: String, default: '' },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

bannerSchema.methods.toClient = function toClient() {
  // The file name changes with every upload, so browsers can cache the picture.
  const version = this.image.split('/').pop();
  return {
    id: this.id,
    tag: this.tag,
    title: this.title,
    note: this.note,
    theme: this.theme,
    category: this.category,
    active: this.active,
    imageUrl: this.image ? `/api/banners/${this.id}/image?v=${version}` : null,
  };
};

export const Banner = mongoose.model('LaundryBanner', bannerSchema, 'laundry_banners');
export { BANNER_THEMES, BANNER_LIMITS };
