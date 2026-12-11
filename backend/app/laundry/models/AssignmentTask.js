import mongoose from 'mongoose';

// A job that has to run at a set time, kept in the database so a restart loses
// nothing. Workers claim a task with a lease; if one dies, the lease runs out and
// another picks the task up. Handlers must be safe to run twice.
const assignmentTaskSchema = new mongoose.Schema(
  {
    // One task per kind and order, so scheduling again moves the time.
    key: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    orderCode: { type: String, required: true, index: true },
    runAt: { type: Date, required: true },
    status: { type: String, enum: ['pending', 'running', 'done', 'cancelled'], default: 'pending' },
    leaseUntil: Date,
    attempts: { type: Number, default: 0 },
    lastError: String,
    doneAt: Date,
  },
  { timestamps: true },
);
assignmentTaskSchema.index({ status: 1, runAt: 1 });
// Finished tasks are cleared after a week.
assignmentTaskSchema.index({ doneAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

export const AssignmentTask = mongoose.model('LaundryAssignmentTask', assignmentTaskSchema, 'laundry_assignmenttasks');
