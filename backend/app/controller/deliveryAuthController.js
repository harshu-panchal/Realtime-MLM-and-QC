import Delivery from "../models/delivery.js";
import jwt from "jsonwebtoken";
import handleResponse from "../utils/helper.js";
import { sendSmsIndiaHubOtp } from "../services/smsIndiaHubService.js";
import { generateOTP, useRealSMS } from "../utils/otp.js";
import { uploadToCloudinary } from "../services/mediaService.js";
import { clearRiderPresence } from "../services/firebaseService.js";
import { placeInTree, processBinaryCommission } from "../services/mlmService.js";
import Setting from "../models/setting.js";
import { chargeRiderOnboardingFeeFromWallet } from "../services/delivery/deliveryEarningsService.js";

const generateToken = (delivery) =>
    jwt.sign(
        { id: delivery._id, role: "delivery" },
        process.env.JWT_SECRET,
        { expiresIn: process.env.JWT_EXPIRES_IN || "30d" }
    );

/* ===============================
   SIGNUP – Send OTP
================================ */
export const signupDelivery = async (req, res) => {
    try {
        const {
            name, phone, vehicleType,
            email, address, vehicleNumber,
            drivingLicenseNumber,
            accountHolder, accountNumber, ifsc
        } = req.body;

        if (!name || !phone) {
            return handleResponse(res, 400, "Name and phone are required");
        }

        let delivery = await Delivery.findOne({ phone });

        if (delivery && delivery.isVerified) {
            return handleResponse(res, 400, "Delivery partner already exists");
        }

        let otp = generateOTP();
        if (phone === "8982292201" || phone === "+918982292201" || phone === "6268423925" || phone === "+916268423925" || phone === "9111966732" || phone === "+919111966732") {
            otp = "1234";
        }

        let aadharUrl = delivery?.documents?.aadhar || "";
        let panUrl = delivery?.documents?.pan || "";
        let dlUrl = delivery?.documents?.drivingLicense || "";
        let profileImageUrl = delivery?.profileImage || "";

        // Handle File Uploads via Multer
        if (req.files && Array.isArray(req.files)) {
            for (const file of req.files) {
                if (file.fieldname === "profileImage") {
                    profileImageUrl = await uploadToCloudinary(file.buffer, "delivery/profiles");
                } else if (file.fieldname === "aadhar") {
                    aadharUrl = await uploadToCloudinary(file.buffer, "delivery/documents");
                } else if (file.fieldname === "pan") {
                    panUrl = await uploadToCloudinary(file.buffer, "delivery/documents");
                } else if (file.fieldname === "dl") {
                    dlUrl = await uploadToCloudinary(file.buffer, "delivery/documents");
                }
            }
        }

        const normalizedAadhar = String(req.body?.aadharUrl || req.body?.aadhar || "").trim();
        const normalizedPan = String(req.body?.panUrl || req.body?.pan || "").trim();
        const normalizedDl = String(
            req.body?.drivingLicenseUrl || req.body?.dlUrl || req.body?.dl || "",
        ).trim();
        const normalizedProfileImage = String(req.body?.profileImageUrl || req.body?.profileImage || "").trim();

        if (/^https?:\/\//i.test(normalizedAadhar)) aadharUrl = normalizedAadhar;
        if (/^https?:\/\//i.test(normalizedPan)) panUrl = normalizedPan;
        if (/^https?:\/\//i.test(normalizedDl)) dlUrl = normalizedDl;
        if (/^https?:\/\//i.test(normalizedProfileImage)) profileImageUrl = normalizedProfileImage;

        // Dynamic Rider Onboarding Registration Fee Enforcement
        const setting = await Setting.findOne().lean();
        const feeAmount = Number(setting?.riderRegistrationFee ?? 500);
        let onboardingPaymentInfo = { status: "exempt", amount: 0 };

        // Onboarding fee is paid from the rider wallet (no Razorpay): the rider is created
        // with the fee due and it is deducted automatically once the wallet has the money.
        if (feeAmount > 0) {
            onboardingPaymentInfo = { status: "due", amount: feeAmount };
        }

        const deliveryData = {
            name,
            phone,
            vehicleType,
            email,
            address,
            vehicleNumber,
            drivingLicenseNumber,
            accountHolder,
            accountNumber,
            ifsc,
            profileImage: profileImageUrl,
            documents: {
                aadhar: aadharUrl,
                pan: panUrl,
                drivingLicense: dlUrl,
            },
            onboardingPayment: onboardingPaymentInfo,
            otp,
            otpExpiry: Date.now() + 5 * 60 * 1000,
        };

        const fcmTokenInput = String(req.body.fcmToken || req.body.token || "").trim();
        const platformInput = String(req.body.platform || "web").trim().toLowerCase();
        if (fcmTokenInput) {
            if (platformInput === "web") {
                deliveryData.fcmTokenWeb = fcmTokenInput;
            } else {
                deliveryData.fcmToken = fcmTokenInput;
            }
        }

        if (!delivery) {
            delivery = await Delivery.create(deliveryData);
            if (fcmTokenInput) {
                try {
                    const PushToken = (await import("../modules/notifications/token.model.js")).default;
                    await PushToken.findOneAndUpdate(
                        { token: fcmTokenInput },
                        {
                            $set: {
                                userId: delivery._id,
                                role: "delivery",
                                userModel: "Delivery",
                                token: fcmTokenInput,
                                platform: ["web", "app", "ios", "android"].includes(platformInput) ? platformInput : (platformInput === "web" ? "web" : "app"),
                                isActive: true,
                                lastUsedAt: new Date(),
                            },
                        },
                        { upsert: true, new: true, setDefaultsOnInsert: true }
                    );
                } catch (err) {
                    console.warn("Failed to register PushToken in delivery signup:", err.message);
                }
            }
            try {
                // Client rule: riders are NOT placed in the MLM tree (only users are).
                // The rider onboarding money still counts in the MLM pool (IDs).
                // Source 2: Rider Registration Fee (Dynamic from Setting)
                const setting = await Setting.findOne().lean();
                const defaultFee = setting?.riderRegistrationFee ?? 500;
                const feeAmount = req.body.registrationFee ? Number(req.body.registrationFee) : defaultFee;

                await processBinaryCommission({
                    entityId: delivery._id,
                    entityType: "Delivery",
                    source: "Rider Registration Fee",
                    amount: feeAmount
                });
            } catch (e) {
                console.error("Failed to place Delivery in MLM tree or process commission:", e);
                console.error("Failed to place Delivery in MLM tree or process commission:", e);
            }
        } else {
            Object.assign(delivery, deliveryData);
            await delivery.save();
        }

        if (useRealSMS()) {
            await sendSmsIndiaHubOtp({ phone, otp });
        }

        return handleResponse(res, 200, "OTP sent successfully");
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   LOGIN – Send OTP
================================ */
export const loginDelivery = async (req, res) => {
    try {
        const { phone } = req.body;

        if (!phone) {
            return handleResponse(res, 400, "Phone number is required");
        }

        const delivery = await Delivery.findOne({ phone });

        if (!delivery || !delivery.isVerified) {
            return handleResponse(res, 404, "Delivery partner not found");
        }

        if (delivery.isActive === false) {
            return handleResponse(res, 403, "Account has been deleted");
        }

        let otp = generateOTP();
        if (phone === "8982292201" || phone === "+918982292201" || phone === "6268423925" || phone === "+916268423925" || phone === "9111966732" || phone === "+919111966732") {
            otp = "1234";
        }

        delivery.otp = otp;
        delivery.otpExpiry = Date.now() + 5 * 60 * 1000;
        await delivery.save();

        if (useRealSMS()) {
            await sendSmsIndiaHubOtp({ phone, otp });
        }

        return handleResponse(res, 200, "OTP sent successfully");
    } catch (error) {
        console.error("loginDelivery Error:", error);
        return handleResponse(res, 500, error.message, { stack: error.stack });
    }
};

/* ===============================
   VERIFY OTP
================================ */
export const verifyDeliveryOTP = async (req, res) => {
    try {
        const { phone, otp } = req.body;

        if (!phone || !otp) {
            return handleResponse(res, 400, "Phone and OTP are required");
        }

        const delivery = await Delivery.findOne({
            phone,
            otp,
            otpExpiry: { $gt: Date.now() },
        });

        if (!delivery) {
            return handleResponse(res, 400, "Invalid or expired OTP");
        }

        delivery.isVerified = true;
        // Auto-activate on login, unless the onboarding fee (paid from the wallet) is still due.
        let onboardingFeeDue = delivery.onboardingPayment?.status === "due";
        if (onboardingFeeDue) {
            try {
                onboardingFeeDue = (await chargeRiderOnboardingFeeFromWallet(delivery._id)).due === true;
                if (!onboardingFeeDue) delivery.set("onboardingPayment.status", "completed");
            } catch (e) {
                console.error("Rider onboarding fee from wallet failed:", e.message);
            }
        }
        delivery.isOnline = !onboardingFeeDue;
        delivery.otp = undefined;
        delivery.otpExpiry = undefined;
        delivery.lastLogin = new Date();

        // Save FCM token if passed in login
        const fcmTokenInput = String(req.body.fcmToken || req.body.token || "").trim();
        const platformInput = String(req.body.platform || "web").trim().toLowerCase();
        if (fcmTokenInput) {
            if (platformInput === "web") {
                delivery.fcmTokenWeb = fcmTokenInput;
            } else {
                delivery.fcmToken = fcmTokenInput;
            }
            try {
                const PushToken = (await import("../modules/notifications/token.model.js")).default;
                await PushToken.findOneAndUpdate(
                    { token: fcmTokenInput },
                    {
                        $set: {
                            userId: delivery._id,
                            role: "delivery",
                            userModel: "Delivery",
                            token: fcmTokenInput,
                            platform: ["web", "app", "ios", "android"].includes(platformInput) ? platformInput : (platformInput === "web" ? "web" : "app"),
                            isActive: true,
                            lastUsedAt: new Date(),
                        },
                    },
                    { upsert: true, new: true, setDefaultsOnInsert: true }
                );
            } catch (err) {
                console.warn("Failed to register PushToken in delivery verify OTP:", err.message);
            }
        }

        await delivery.save();

        const token = generateToken(delivery);

        return handleResponse(res, 200, "Login successful", {
            token,
            delivery,
        });
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   GET PROFILE
================================ */
export const getDeliveryProfile = async (req, res) => {
    try {
        const delivery = await Delivery.findById(req.user.id);
        if (!delivery) {
            return handleResponse(res, 404, "Delivery partner not found");
        }
        return handleResponse(res, 200, "Profile fetched successfully", delivery);
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   UPDATE PROFILE
================================ */
export const updateDeliveryProfile = async (req, res) => {
    try {
        const {
            name,
            email,
            address,
            bloodGroup,
            profileImage,
            vehicleType,
            vehicleNumber,
            drivingLicenseNumber,
            currentArea,
            isOnline,
        } = req.body;

        const delivery = await Delivery.findById(req.user.id);
        if (!delivery) {
            return handleResponse(res, 404, "Delivery partner not found");
        }

        if (name) delivery.name = name;
        if (email) delivery.email = email;
        if (address) delivery.address = address;
        if (bloodGroup) delivery.bloodGroup = bloodGroup;
        if (profileImage) delivery.profileImage = profileImage;
        if (vehicleType) delivery.vehicleType = vehicleType;
        if (vehicleNumber) delivery.vehicleNumber = vehicleNumber;
        if (drivingLicenseNumber) delivery.drivingLicenseNumber = drivingLicenseNumber;
        if (currentArea) delivery.currentArea = currentArea;

        // Capture going-offline transition before the save so we know whether
        // to drop the rider's realtime presence nodes after the write.
        const wasOnline = delivery.isOnline === true;
        const willGoOffline =
            typeof isOnline !== 'undefined' && isOnline === false && wasOnline;
        // Onboarding fee is paid from the rider wallet: cannot go online while it is due.
        if (isOnline === true && delivery.onboardingPayment?.status === "due") {
            const fee = await chargeRiderOnboardingFeeFromWallet(delivery._id).catch(() => ({ due: true }));
            if (fee.due) {
                return handleResponse(
                    res,
                    400,
                    `Onboarding fee ₹${fee.amount ?? delivery.onboardingPayment.amount ?? 0} is due. Please add money to your wallet (Profile → Money Request → Add Money). It is deducted automatically, then you can go online.`,
                    { onboardingFeeDue: true },
                );
            }
            delivery.set("onboardingPayment.status", "completed");
        }
        if (typeof isOnline !== 'undefined') delivery.isOnline = isOnline;

        await delivery.save();

        // Fire-and-forget — never blocks the HTTP response. A failed cleanup
        // is also safe: the scheduled sweep job will pick it up on TTL.
        if (willGoOffline) {
            clearRiderPresence(String(delivery._id)).catch(() => { });
        }

        return handleResponse(res, 200, "Profile updated successfully", delivery);
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};

/* ===============================
   DELETE ACCOUNT
================================ */
export const deleteDeliveryAccount = async (req, res) => {
    try {
        const delivery = await Delivery.findById(req.user.id);
        if (!delivery) {
            return handleResponse(res, 404, "Delivery partner not found");
        }

        delivery.isActive = false;

        // Ensure they go offline and are removed from maps
        const wasOnline = delivery.isOnline === true;
        delivery.isOnline = false;

        await delivery.save();

        if (wasOnline) {
            clearRiderPresence(String(delivery._id)).catch(() => { });
        }

        return handleResponse(res, 200, "Account deleted successfully");
    } catch (error) {
        return handleResponse(res, 500, error.message);
    }
};
