import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// An audit trail of everything that happens to a driver assignment and its trip:
// who did it, when, and what changed. Rows are only ever added.
const jobEventSchema = new mongoose.Schema({
  orderCode: { type: String, required: true, index: true },
  job: { type: ObjectId, ref: 'LaundryJob', default: null },
  broadcast: { type: ObjectId, ref: 'LaundryZoneBroadcast', default: null },
  driver: { type: ObjectId, ref: 'LaundryDriver', default: null },
  action: { type: String, required: true },
  // For trip events: which trip, and where the driver was, if known.
  leg: { type: String, enum: ['pickup', 'delivery'] },
  location: { type: new mongoose.Schema({ lat: Number, lng: Number }, { _id: false }), default: undefined },
  from: String,
  to: String,
  actorType: { type: String, enum: ['seller', 'driver', 'admin', 'customer', 'system'], required: true },
  actorId: { type: ObjectId, default: null },
  note: { type: String, default: '' },
  at: { type: Date, default: Date.now, index: true },
  // Set once the notifier has looked at this event, so it is announced only once.
  pushed: Boolean,
});
jobEventSchema.index({ pushed: 1, at: 1 });

export const JobEvent = mongoose.model('LaundryJobEvent', jobEventSchema, 'laundry_jobevents');
