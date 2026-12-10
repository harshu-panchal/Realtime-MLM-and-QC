import mongoose from 'mongoose';

const sessionSchema = new mongoose.Schema({
  // Only a hash is stored, so a database leak does not expose usable tokens.
  tokenHash: { type: String, required: true, unique: true },
  driver: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryDriver', required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const Session = mongoose.model('LaundryDriverSession', sessionSchema, 'laundry_driversessions');
