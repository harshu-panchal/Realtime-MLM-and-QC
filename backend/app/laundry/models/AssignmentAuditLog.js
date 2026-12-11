import mongoose from 'mongoose';

// Who changed the driver and assignment settings, and what they changed.
const assignmentAuditLogSchema = new mongoose.Schema({
  actor: { type: String, required: true },
  action: { type: String, required: true, index: true },
  changes: { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now, index: true },
});

export const AssignmentAuditLog = mongoose.model('LaundryAssignmentAuditLog', assignmentAuditLogSchema, 'laundry_assignmentauditlogs');
