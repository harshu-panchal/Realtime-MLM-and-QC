import mongoose from 'mongoose';
import { Offer } from './Offer.js';

const SERVICE_CATEGORIES = {
  'wash-iron': 'Wash & iron',
  'by-weight': 'By weight',
  'dry-clean': 'Dry clean',
  packages: 'Packages',
  ironing: 'Ironing',
  premium: 'Premium',
};

const PRICING_MODELS = { piece: 'Per piece', kg: 'Per kg', pack: 'Per package' };

const serviceSchema = new mongoose.Schema({
  category: { type: String, enum: Object.keys(SERVICE_CATEGORIES), required: true },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  pricingModel: { type: String, enum: Object.keys(PRICING_MODELS), required: true },
  price: { type: Number, required: true, min: 1 },
  available: { type: Boolean, default: true },
  demo: Boolean,
});
serviceSchema.index({ category: 1, name: 1 }, { unique: true });

export const Service = mongoose.model('LaundryService', serviceSchema, 'laundry_services');
export { Offer, SERVICE_CATEGORIES, PRICING_MODELS };
