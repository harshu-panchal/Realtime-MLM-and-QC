import mongoose from "mongoose";

export const DRIVER_VERIFICATION_STATUSES = Object.freeze([
  "incomplete",
  "pending",
  "approved",
  "rejected",
  "suspended",
]);

export const DRIVER_DOC_CHECK_STATUSES = Object.freeze([
  "pending",
  "approved",
  "rejected",
]);

export const DRIVER_VEHICLE_TYPES = Object.freeze([
  "two_wheeler",
  "three_wheeler",
  "four_wheeler",
  "van",
  "bike",
  "scooter",
  "cycle",
]);

const docCheckSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: DRIVER_DOC_CHECK_STATUSES,
      default: "pending",
    },
    note: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { _id: false },
);

const timelineEntrySchema = new mongoose.Schema(
  {
    status: { type: String, required: true, trim: true },
    note: { type: String, trim: true, default: "" },
    actorRole: { type: String, enum: ["driver", "admin", "system"], default: "system" },
    actorId: { type: mongoose.Schema.Types.ObjectId, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const driverSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Driver name is required"],
      trim: true,
    },
    phone: {
      type: String,
      required: [true, "Mobile number is required"],
      unique: true,
      trim: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
    },
    address: {
      type: String,
      trim: true,
      default: "",
    },
    city: {
      type: String,
      trim: true,
      default: "",
    },
    currentArea: {
      type: String,
      trim: true,
      default: "",
    },
    profileImage: {
      type: String,
      trim: true,
      default: "",
    },

    vehicleType: {
      type: String,
      enum: DRIVER_VEHICLE_TYPES,
      default: "two_wheeler",
    },
    vehicleNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
    },
    drivingLicenseNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
    },
    aadharNumber: {
      type: String,
      trim: true,
      default: "",
    },
    panNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
    },

    documents: {
      aadharFront: { type: String, trim: true, default: "" },
      aadharBack: { type: String, trim: true, default: "" },
      panCard: { type: String, trim: true, default: "" },
      drivingLicense: { type: String, trim: true, default: "" },
      vehicleRc: { type: String, trim: true, default: "" },
      selfie: { type: String, trim: true, default: "" },
    },

    documentChecks: {
      aadhar: { type: docCheckSchema, default: () => ({ status: "pending", note: "" }) },
      pan: { type: docCheckSchema, default: () => ({ status: "pending", note: "" }) },
      drivingLicense: { type: docCheckSchema, default: () => ({ status: "pending", note: "" }) },
      vehicleRc: { type: docCheckSchema, default: () => ({ status: "pending", note: "" }) },
      selfie: { type: docCheckSchema, default: () => ({ status: "pending", note: "" }) },
    },

    verificationStatus: {
      type: String,
      enum: DRIVER_VERIFICATION_STATUSES,
      default: "incomplete",
    },
    phoneVerified: {
      type: Boolean,
      default: false,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: false,
    },
    isOnline: {
      type: Boolean,
      default: false,
    },

    rejectedFields: {
      type: [String],
      default: [],
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: "",
    },
    suspensionReason: {
      type: String,
      trim: true,
      default: "",
    },
    verificationNote: {
      type: String,
      trim: true,
      default: "",
    },
    statusBeforeSuspension: {
      type: String,
      enum: ["incomplete", "pending", "approved", "rejected", null],
      default: null,
    },

    submittedAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    verificationTimeline: {
      type: [timelineEntrySchema],
      default: [],
    },

    location: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number],
        default: [0, 0],
      },
    },
    lastLocationAt: { type: Date, default: null },

    payoutPerTrip: {
      type: Number,
      default: 40,
      min: 0,
    },

    role: {
      type: String,
      default: "driver",
    },
    otp: {
      type: String,
      select: false,
    },
    otpExpiry: {
      type: Date,
      select: false,
    },
    lastLogin: { type: Date, default: null },

    fcmToken: {
      type: String,
      default: null,
      trim: true,
    },
    fcmTokenWeb: {
      type: String,
      default: null,
      trim: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

driverSchema.index({ location: "2dsphere" });
driverSchema.index({ verificationStatus: 1, isActive: 1, isOnline: 1 });

driverSchema.virtual("id").get(function () {
  return this._id ? this._id.toHexString() : undefined;
});

export default mongoose.model("Driver", driverSchema);
