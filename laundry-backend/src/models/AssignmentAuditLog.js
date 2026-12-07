const mongoose = require('mongoose');

// Who changed the driver and assignment settings, and what they changed.
const assignmentAuditLogSchema = new mongoose.Schema({
  actor: { type: String, required: true },
  action: { type: String, required: true, index: true },
  changes: { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: Date, default: Date.now, index: true },
});

module.exports = { AssignmentAuditLog: mongoose.model('AssignmentAuditLog', assignmentAuditLogSchema) };
