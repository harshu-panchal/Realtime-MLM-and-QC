import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const offerAuditLogSchema = new mongoose.Schema({
  actorType: { type: String, enum: ['admin', 'customer', 'system'], required: true },
  actorId: { type: ObjectId, default: null },
  actorLabel: { type: String, default: '' },
  action: { type: String, required: true, index: true },
  offer: { type: ObjectId, ref: 'LaundryOffer', default: null, index: true },
  offerCode: { type: String, default: '' },
  orderCode: { type: String, default: '' },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now, index: true },
});

const OfferAuditLog =
  mongoose.models.LaundryOfferAuditLog || mongoose.model('LaundryOfferAuditLog', offerAuditLogSchema, 'laundry_offerauditlogs');

export { OfferAuditLog };
