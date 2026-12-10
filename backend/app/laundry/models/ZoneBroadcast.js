import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// active -> accepted | expired | cancelled
const BROADCAST_STATUSES = ['active', 'accepted', 'expired', 'cancelled'];

// A seller's request to every eligible independent driver in a zone. Whoever
// accepts first gets the trip.
const broadcastSchema = new mongoose.Schema(
  {
    orderCode: { type: String, required: true },
    shop: { type: ObjectId, ref: 'LaundryShop', required: true },
    zone: { type: ObjectId, ref: 'LaundryZone', default: null },
    zoneName: { type: String, default: '' },
    // The trip being offered: the pickup, or the return delivery.
    tripType: { type: String, enum: ['pickup', 'delivery'], default: 'pickup' },
    // 'seller': only this shop's own linked drivers were asked, with priority.
    // 'independent': every eligible platform driver in the zone was asked.
    scope: { type: String, enum: ['seller', 'independent'], default: 'independent' },
    // 1 for the first broadcast of an order, then one more per retry.
    attempt: { type: Number, default: 1 },
    status: { type: String, enum: BROADCAST_STATUSES, default: 'active' },
    startedAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    closedAt: Date,
    // Drivers the request was sent to. Kept as ids, never customer data.
    targets: [{ type: ObjectId, ref: 'LaundryDriver' }],
    acceptedDriver: { type: ObjectId, ref: 'LaundryDriver', default: null },
    job: { type: ObjectId, ref: 'LaundryJob', default: null },
    // Estimated pay shown to drivers, fixed when the broadcast starts.
    estimatedEarning: { type: Number, default: 0 },
    distanceKm: Number,
    startedBy: { type: String, default: '' },
    // Set once the drivers have been sent the push notification.
    pushed: { type: Boolean, default: null },
    closeReason: { type: String, default: '' },
  },
  { timestamps: true },
);

// Never two live broadcasts for one trip of an order. Replaces the older
// per-order index "one_active_broadcast" when indexes are synced at start-up.
broadcastSchema.index(
  { orderCode: 1, tripType: 1 },
  { unique: true, partialFilterExpression: { status: 'active' }, name: 'one_active_broadcast_per_trip' },
);
broadcastSchema.index({ targets: 1, status: 1, expiresAt: 1 });
broadcastSchema.index({ shop: 1, createdAt: -1 });

// How one driver answered. A rejection keeps the driver out of retries.
const responseSchema = new mongoose.Schema(
  {
    broadcast: { type: ObjectId, ref: 'LaundryZoneBroadcast', required: true },
    orderCode: { type: String, required: true },
    driver: { type: ObjectId, ref: 'LaundryDriver', required: true },
    action: { type: String, enum: ['rejected', 'accepted', 'lost', 'ignored'], required: true },
    reason: { type: String, default: '' },
    at: { type: Date, default: Date.now },
  },
  { timestamps: false },
);
responseSchema.index({ broadcast: 1, driver: 1 }, { unique: true });
responseSchema.index({ orderCode: 1, driver: 1, action: 1 });

export const ZoneBroadcast = mongoose.model('LaundryZoneBroadcast', broadcastSchema, 'laundry_zonebroadcasts');
export const ZoneBroadcastResponse = mongoose.model('LaundryZoneBroadcastResponse', responseSchema, 'laundry_zonebroadcastresponses');
export { BROADCAST_STATUSES };
