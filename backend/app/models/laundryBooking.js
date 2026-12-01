import mongoose from "mongoose";

export const LAUNDRY_BOOKING_STATUSES = Object.freeze([
  "pending_assignment",
  "pickup_assigned",
  "pickup_started",
  "picked_up",
  "processing",
  "drop_assigned",
  "out_for_delivery",
  "delivered",
  "cancelled",
]);

const laundryAddressSchema = new mongoose.Schema(
  {
    addressLine: { type: String, trim: true, default: "" },
    area: { type: String, trim: true, default: "" },
    city: { type: String, trim: true, default: "" },
    pincode: { type: String, trim: true, default: "" },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
  },
  { _id: false },
);

const laundryBookingItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    quantity: { type: Number, default: 1, min: 0 },
    weightKg: { type: Number, default: 0, min: 0 },
    price: { type: Number, default: 0, min: 0 },
    pricingUnit: {
      type: String,
      enum: ["per_piece", "per_kg", "per_pair", "flat"],
      default: "per_piece",
    },
  },
  { _id: false },
);

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true, trim: true },
    note: { type: String, trim: true, default: "" },
    updatedByRole: { type: String, trim: true, default: "system" },
    updatedById: { type: mongoose.Schema.Types.ObjectId, default: null },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const laundryBookingSchema = new mongoose.Schema(
  {
    bookingNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    customerName: {
      type: String,
      required: true,
      trim: true,
    },
    customerPhone: {
      type: String,
      required: true,
      trim: true,
    },
    pickupAddress: {
      type: laundryAddressSchema,
      default: () => ({}),
    },
    dropAddress: {
      type: laundryAddressSchema,
      default: () => ({}),
    },
    serviceCategory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      default: null,
    },
    serviceName: {
      type: String,
      trim: true,
      default: "Laundry Service",
    },
    items: {
      type: [laundryBookingItemSchema],
      default: [],
    },
    totalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    paymentMode: {
      type: String,
      enum: ["COD", "ONLINE"],
      default: "COD",
    },
    codAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    codCollected: {
      type: Boolean,
      default: false,
    },
    codDeposited: {
      type: Boolean,
      default: false,
    },
    driver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Driver",
      default: null,
      index: true,
    },
    driverTripFee: {
      type: Number,
      default: 40,
      min: 0,
    },
    driverEarning: {
      type: Number,
      default: 40,
      min: 0,
    },
    payoutSettled: {
      type: Boolean,
      default: false,
    },
    pickupSlot: {
      type: String,
      trim: true,
      default: "",
    },
    dropSlot: {
      type: String,
      trim: true,
      default: "",
    },
    status: {
      type: String,
      enum: LAUNDRY_BOOKING_STATUSES,
      default: "pending_assignment",
      index: true,
    },
    pickupOtp: {
      type: String,
      trim: true,
      default: "1234",
    },
    dropOtp: {
      type: String,
      trim: true,
      default: "1234",
    },
    pickupWeightKg: {
      type: Number,
      default: 0,
      min: 0,
    },
    pickupNotes: {
      type: String,
      trim: true,
      default: "",
    },
    assignedAt: { type: Date, default: null },
    pickedUpAt: { type: Date, default: null },
    processingAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    onTime: {
      type: Boolean,
      default: true,
    },
    declinedBy: [
      {
        driverId: { type: mongoose.Schema.Types.ObjectId, ref: "Driver" },
        reason: { type: String, trim: true, default: "" },
        declinedAt: { type: Date, default: Date.now },
      },
    ],
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

laundryBookingSchema.index({ driver: 1, status: 1, updatedAt: -1 });
laundryBookingSchema.index({ status: 1, createdAt: -1 });

export default mongoose.model("LaundryBooking", laundryBookingSchema);
