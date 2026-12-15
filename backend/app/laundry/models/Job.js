import mongoose from 'mongoose';
import * as __trips from '../services/trips.js';

const jobSchema = new mongoose.Schema(
  {
    orderId: { type: String, required: true },
    type: { type: String, enum: ['pickup', 'delivery'], required: true },
    driver: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryDriver', required: true },
    // offered -> assigned -> done | missed, or offered -> declined | expired.
    // An admin can cancel a job that is still offered or assigned.
    status: {
      type: String,
      enum: ['offered', 'assigned', 'done', 'missed', 'declined', 'expired', 'cancelled'],
      default: 'offered',
    },
    // Where the trip itself has got to: see services/trips.js. `status` above
    // stays the coarse state that pay, stats and eligibility read. Absent on
    // jobs from before trips were tracked.
    tripStatus: {
      type: String,
      enum: [
        'offered',
        'accepted',
        'heading_to_pickup',
        'arrived_at_pickup',
        'picked_up',
        'heading_to_drop',
        'arrived_at_drop',
        'completed',
        'declined',
        'expired',
        'missed',
        'cancelled',
      ],
    },
    // When each trip status was reached, for the timeline. Who did it is in JobEvent.
    tripTimes: [new mongoose.Schema({ status: String, at: Date, lat: Number, lng: Number }, { _id: false })],
    // Who chose this driver: an admin, the dispatcher, the seller's own driver,
    // or a driver who won a zone broadcast. Absent on jobs from before sellers assigned.
    assignmentType: { type: String, enum: ['admin', 'auto', 'personal', 'broadcast'] },
    shopRef: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryShop' },
    broadcast: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryZoneBroadcast' },
    // Offered by automatic assignment, which withdraws it after `offerExpiresAt`.
    auto: { type: Boolean, default: false },
    offerExpiresAt: Date,
    zoneName: String,
    // False once a job has been replaced, so the order can be assigned again.
    current: { type: Boolean, default: true },
    // Set when this job was one of several bookings bulk-assigned to the same
    // driver at once: `id` is shared by every job in that run, `seq` is this
    // job's place in the route (1-based, nearest the shop first), `total` how
    // many stops the run has. Absent on a job assigned on its own.
    route: {
      type: new mongoose.Schema({ id: String, seq: Number, total: Number }, { _id: false }),
      default: undefined,
    },
    day: { type: String, required: true }, // "YYYY-MM-DD"
    slotLabel: { type: String, default: '' }, // pickups, e.g. "10 AM – 12 PM"
    dueAt: { type: Date, required: true },
    customer: {
      name: { type: String, required: true },
      phone: { type: String, required: true },
      address: { type: String, required: true },
      area: { type: String, required: true },
      note: { type: String, default: '' },
      location: { type: new mongoose.Schema({ lat: Number, lng: Number }, { _id: false }) },
    },
    // The partner shop where the clothes are cleaned, if the order was booked with one.
    shop: {
      type: new mongoose.Schema({ name: String, address: String, lat: Number, lng: Number, phone: String }, { _id: false }),
      default: undefined,
    },
    // One way between the shop and the customer.
    distanceKm: Number,
    distanceSource: { type: String, enum: ['road', 'estimate', 'admin'] },
    service: { type: String, default: '' },

    // Estimated at booking; replaced by the driver's count at pickup.
    bags: { type: Number, default: 1 },
    pieces: { type: Number, default: 1 },
    weightKg: { type: Number, default: 0 },

    otp: { type: String, required: true },
    otpAttempts: { type: Number, default: 0 },
    otpLockedUntil: { type: Date, default: null },

    payment: {
      method: { type: String, enum: ['cod', 'online', 'wallet', 'rewardWallet'], default: 'online' },
      amount: { type: Number, default: 0 },
      cashStatus: { type: String, enum: ['collected', 'partial', 'not_paid', null], default: null },
      collected: { type: Number, default: 0 },
      // What a broadcast driver still owes the admin for this job's COD cash,
      // after keeping their own trip pay: see services/driverEarnings
      // settleCashCollection. 0 for every job that is not the one that
      // collected the cash.
      netOwed: { type: Number, default: 0 },
      // Set once the admin has confirmed a DriverRemittance covering this job.
      depositedAt: { type: Date, default: null },
    },

    photo: String,
    pushed: Boolean, // the driver was notified
    // What the driver receives for this trip, after commission and its GST.
    earning: { type: Number, default: 0 },
    // How `earning` was worked out, fixed when the trip was offered. `payer`
    // says whose rate card this is: the platform (independent drivers) or the
    // seller (their own drivers, who settle this amount outside the app).
    pay: {
      payer: { type: String, enum: ['platform', 'seller'] },
      baseFee: Number,
      includedKm: Number,
      perKmAfter: Number,
      perKm: Number, // legacy jobs priced before the tiered formula existed
      gross: Number,
      commissionRate: Number,
      commission: Number,
      commissionGstRate: Number,
      commissionGst: Number,
    },
    payoutId: { type: mongoose.Schema.Types.ObjectId, ref: 'LaundryDriverPayout', default: null },
    // True once this job's trip pay has been kept by the driver out of COD
    // cash they collected (same order, same driver), rather than paid by the
    // admin: see services/driverEarnings.settleCashCollection. Excluded from
    // PLATFORM_PAYABLE so the admin never also pays it through DriverPayout.
    cashSettled: { type: Boolean, default: false },
    acceptedAt: Date,
    closedAt: Date, // set when the job becomes done, missed or declined
    onTime: Boolean,
    missedReason: String,
  },
  { timestamps: true },
);

// One live pickup and one live delivery per order.
jobSchema.index(
  { orderId: 1, type: 1 },
  { name: 'one_current_job', unique: true, partialFilterExpression: { current: true } },
);
jobSchema.index({ driver: 1, status: 1, closedAt: -1 });

/** The job as the app sees it. The customer's OTP is never included. */
jobSchema.methods.toClient = function toClient() {
  const { name, phone, address, area, note, location } = this.customer;
  return {
    id: this.id,
    orderId: this.orderId,
    type: this.type,
    status: this.status,
    day: this.day,
    slotLabel: this.slotLabel,
    dueAt: this.dueAt,
    customer: {
      name,
      phone,
      address,
      area,
      note,
      location: location ? { lat: location.lat, lng: location.lng } : null,
    },
    zoneName: this.zoneName ?? '',
    // Which leg this is, and where it starts and ends.
    tripType: this.type === 'pickup' ? 'PICKUP' : 'RETURN',
    tripLabel: this.type === 'pickup' ? 'Pickup trip' : 'Return delivery trip',
    from: this.type === 'pickup' ? 'customer' : 'shop',
    to: this.type === 'pickup' ? 'shop' : 'customer',
    shop: this.shop?.name
      ? {
          name: this.shop.name,
          address: this.shop.address,
          lat: this.shop.lat,
          lng: this.shop.lng,
          phone: this.shop.phone ?? null,
        }
      : null,
    offerExpiresAt: this.status === 'offered' ? (this.offerExpiresAt ?? null) : null,
    route: this.route?.id ? { id: this.route.id, seq: this.route.seq, total: this.route.total } : null,
    distanceKm: this.distanceKm,
    service: this.service,
    bags: this.bags,
    pieces: this.pieces,
    weightKg: this.weightKg,
    payment: {
      method: this.payment.method,
      amount: this.payment.amount,
      cashStatus: this.payment.cashStatus,
      collected: this.payment.collected,
    },
    pay: this.payBreakdown(),
    paidOut: Boolean(this.payoutId),
    closedAt: this.closedAt ?? null,
    missedReason: this.missedReason ?? null,
    trip: __trips.tripView(this),
  };
};

/** Jobs saved before commission existed paid the driver their whole fee. */
jobSchema.methods.payBreakdown = function payBreakdown() {
  return {
    payer: this.pay?.payer ?? (this.assignmentType === 'personal' ? 'seller' : 'platform'),
    baseFee: this.pay?.baseFee ?? 0,
    includedKm: this.pay?.includedKm ?? 0,
    perKmAfter: this.pay?.perKmAfter ?? this.pay?.perKm ?? 0,
    // 0 for trips that paid a fixed fee.
    perKm: this.pay?.perKm ?? 0,
    distanceKm: this.distanceKm ?? null,
    gross: this.pay?.gross ?? this.earning,
    commissionRate: this.pay?.commissionRate ?? 0,
    commission: this.pay?.commission ?? 0,
    commissionGstRate: this.pay?.commissionGstRate ?? 0,
    commissionGst: this.pay?.commissionGst ?? 0,
    net: this.earning,
  };
};

export const Job = mongoose.model('LaundryJob', jobSchema, 'laundry_jobs');
