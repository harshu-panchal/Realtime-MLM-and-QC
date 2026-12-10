import mongoose from 'mongoose';

const adminSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  salt: { type: String, required: true },
  failedAttempts: { type: Number, default: 0 },
  lockedUntil: { type: Date, default: null },
});

const sessionSchema = new mongoose.Schema({
  // Only a hash is stored, so a database leak does not expose usable tokens.
  tokenHash: { type: String, required: true, unique: true },
  admin: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryAdmin', required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const Admin = mongoose.model('LaundryAdmin', adminSchema, 'laundry_admins');
export const AdminSession = mongoose.model('LaundryAdminSession', sessionSchema, 'laundry_adminsessions');
