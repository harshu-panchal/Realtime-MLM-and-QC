import mongoose from 'mongoose';

// A phone or browser that wants notifications, for one signed-in person.
const pushTokenSchema = new mongoose.Schema(
  {
    audience: { type: String, enum: ['customer', 'driver', 'shop'], required: true },
    owner: { type: mongoose.Schema.Types.ObjectId, required: true },
    token: { type: String, required: true },
  },
  { timestamps: true },
);
// One browser can hold a login for each app, but only one person per app.
pushTokenSchema.index({ token: 1, audience: 1 }, { unique: true });
pushTokenSchema.index({ audience: 1, owner: 1 });

export const PushToken = mongoose.model('LaundryPushToken', pushTokenSchema, 'laundry_pushtokens');
