import mongoose from "mongoose";

const deliverySchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },

        phone: {
            type: String,
            required: true,
            unique: true,
        },

        vehicleType: {
            type: String,
            enum: ["bike", "cycle", "scooter"],
            default: "bike",
        },

        email: {
            type: String,
            trim: true,
        },

        address: {
            type: String,
            trim: true,
        },

        accountHolder: {
            type: String,
            trim: true,
        },

        accountNumber: {
            type: String,
            trim: true,
        },

        ifsc: {
            type: String,
            trim: true,
        },

        documents: {
            aadhar: { type: String },
            pan: { type: String },
            drivingLicense: { type: String },
        },

        vehicleNumber: {
            type: String,
            trim: true,
        },

        drivingLicenseNumber: {
            type: String,
            trim: true,
        },

        currentArea: {
            type: String,
            trim: true,
        },
        profileImage: {
            type: String,
            trim: true,
        },

        isVerified: {
            type: Boolean,
            default: false,
        },



        isOnline: {
            type: Boolean,
            default: true,
        },
        isActive: {
            type: Boolean,
            default: true,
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
        emergencyContacts: [
            {
                name: { type: String, required: true, trim: true },
                phone: { type: String, required: true, trim: true },
            },
        ],

        role: {
            type: String,
            default: "delivery",
        },
        // Set when a seller (with free delivery) adds this rider as their own.
        // null = normal platform rider.
        sellerId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Seller",
            default: null,
            index: true,
        },

        otp: {
            type: String,
            select: false,
        },

        otpExpiry: {
            type: Date,
            select: false,
        },

        lastLogin: Date,

        /** Last GPS fix from POST /delivery/location (for radius matching). */
        lastLocationAt: {
            type: Date,
        },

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

        onboardingPayment: {
            status: {
                type: String,
                enum: ["pending", "completed", "exempt"],
                default: "pending",
            },
            amount: { type: Number, default: 0 },
            razorpayOrderId: { type: String, trim: true },
            razorpayPaymentId: { type: String, trim: true },
            paidAt: { type: Date },
        },

        commissionType: {
            type: String,
            enum: ["percentage", "fixed"],
            default: "fixed",
        },
        commissionValue: {
            type: Number,
            default: null,
            min: 0,
        },
        dailySubscriptionFee: {
            type: Number,
            default: null,
            min: 0,
        },
    },
    {
        timestamps: true,
        toJSON: { virtuals: true },
        toObject: { virtuals: true }
    }
);

deliverySchema.index({ location: "2dsphere" });
deliverySchema.index({ isOnline: 1, isVerified: 1 });

deliverySchema.virtual('id').get(function () {
    return this._id.toHexString();
});

export default mongoose.model("Delivery", deliverySchema);
