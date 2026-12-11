import mongoose from 'mongoose';

// Every automatic notification as the person's app lists it: the in-app history.
// Written whether or not a phone received the push, and cleared after 90 days.
const appNotificationSchema = new mongoose.Schema({
  audience: { type: String, enum: ['customer', 'driver', 'shop'], required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, required: true },
  type: { type: String, required: true },
  title: { type: String, required: true },
  body: { type: String, default: '' },
  link: { type: String, default: '' },
  orderCode: { type: String, default: '' },
  readAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now, expires: 90 * 24 * 3600 },
});
appNotificationSchema.index({ audience: 1, owner: 1, createdAt: -1 });

export const AppNotification = mongoose.model('LaundryAppNotification', appNotificationSchema, 'laundry_appnotifications');
