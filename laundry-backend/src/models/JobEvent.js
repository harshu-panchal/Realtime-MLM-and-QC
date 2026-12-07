const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;

// An audit trail of everything that happens to a driver assignment: who did it,
// when, and what changed. Rows are only ever added.
const jobEventSchema = new mongoose.Schema({
  orderCode: { type: String, required: true, index: true },
  job: { type: ObjectId, ref: 'Job', default: null },
  broadcast: { type: ObjectId, ref: 'ZoneBroadcast', default: null },
  driver: { type: ObjectId, ref: 'Driver', default: null },
  action: { type: String, required: true },
  from: String,
  to: String,
  actorType: { type: String, enum: ['seller', 'driver', 'admin', 'customer', 'system'], required: true },
  actorId: { type: ObjectId, default: null },
  note: { type: String, default: '' },
  at: { type: Date, default: Date.now, index: true },
});

module.exports = { JobEvent: mongoose.model('JobEvent', jobEventSchema) };
