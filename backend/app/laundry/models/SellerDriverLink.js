import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// invited: the seller asked, the driver has not answered.
// active: the driver accepted; usable once the driver is also approved.
// declined / removed: kept as history. A removal never touches the driver account.
const LINK_STATUSES = ['invited', 'active', 'declined', 'removed'];

// A seller's claim on a driver, kept apart from the driver account so removing it
// never deletes the driver or the bookings they handled.
const sellerDriverLinkSchema = new mongoose.Schema(
  {
    shop: { type: ObjectId, ref: 'LaundryShop', required: true },
    // Null until the invited number has a driver account.
    driver: { type: ObjectId, ref: 'LaundryDriver', default: null },
    phone: { type: String, required: true },
    // What the seller typed, shown to the driver in the invitation.
    name: { type: String, required: true, trim: true, maxlength: 60 },
    email: { type: String, trim: true, maxlength: 120, default: '' },
    // Set only when the seller created this driver's login directly (phone +
    // password, no OTP). Kept in the clear so the seller can look it up again
    // to give to the driver; never shown to anyone but this seller.
    password: { type: String, default: '' },
    vehicle: {
      type: { type: String, default: '' },
      plate: { type: String, default: '' },
    },
    zones: [{ type: ObjectId, ref: 'LaundryZone' }],
    status: { type: String, enum: LINK_STATUSES, default: 'invited' },
    invitedAt: { type: Date, default: Date.now },
    acceptedAt: Date,
    endedAt: Date,
    endedBy: { type: String, enum: ['seller', 'driver', 'admin', null], default: null },
  },
  { timestamps: true },
);

// One live invitation or link per seller and phone number.
sellerDriverLinkSchema.index(
  { shop: 1, phone: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['invited', 'active'] } } },
);
sellerDriverLinkSchema.index({ driver: 1, status: 1 });
sellerDriverLinkSchema.index({ phone: 1, status: 1 });

export const SellerDriverLink = mongoose.model('LaundrySellerDriverLink', sellerDriverLinkSchema, 'laundry_sellerdriverlinks');
export { LINK_STATUSES };
