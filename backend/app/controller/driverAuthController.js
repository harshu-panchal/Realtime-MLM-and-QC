import jwt from "jsonwebtoken";
import Driver from "../models/driver.js";
import handleResponse from "../utils/helper.js";
import { generateOTP, useRealSMS } from "../utils/otp.js";
import { sendSmsIndiaHubOtp } from "../services/smsIndiaHubService.js";
import {
  applyVerificationSubmission,
  isValidDriverPhone,
  normalizeDriverPhone,
  sanitizeDriver,
} from "../services/driverVerificationService.js";

const generateToken = (driver) =>
  jwt.sign(
    { id: driver._id, role: "driver" },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "30d" },
  );

/* ===============================
   SIGNUP – Register / Update + Send OTP
================================ */
export const sendDriverSignupOtp = async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    const phone = normalizeDriverPhone(req.body?.phone);

    if (!name || !isValidDriverPhone(phone)) {
      return handleResponse(res, 400, "Valid name and 10-digit mobile number are required");
    }

    let driver = await Driver.findOne({ phone });
    if (driver && driver.verificationStatus === "approved" && driver.isVerified) {
      return handleResponse(
        res,
        400,
        "A verified driver account already exists with this mobile number. Please log in.",
      );
    }

    const submissionData = await applyVerificationSubmission({
      existingDriver: driver,
      files: req.files || [],
      body: { ...req.body, name },
      actorRole: "driver",
      actorId: driver?._id || null,
    });

    const otp = generateOTP();
    const otpExpiry = new Date(Date.now() + 5 * 60 * 1000);

    if (!driver) {
      driver = await Driver.create({
        ...submissionData,
        phone,
        role: "driver",
        otp,
        otpExpiry,
      });
    } else {
      Object.assign(driver, submissionData, { otp, otpExpiry });
      await driver.save();
    }

    if (useRealSMS()) {
      await sendSmsIndiaHubOtp({ phone, otp });
    }

    return handleResponse(res, 200, "OTP sent successfully", {
      phone,
      verificationStatus: driver.verificationStatus,
    });
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

/* ===============================
   LOGIN – Send OTP
================================ */
export const sendDriverLoginOtp = async (req, res) => {
  try {
    const phone = normalizeDriverPhone(req.body?.phone);
    if (!isValidDriverPhone(phone)) {
      return handleResponse(res, 400, "Valid 10-digit mobile number is required");
    }

    const driver = await Driver.findOne({ phone });
    if (!driver) {
      return handleResponse(
        res,
        404,
        "No driver account found for this mobile number. Please register first.",
      );
    }

    const otp = generateOTP();
    driver.otp = otp;
    driver.otpExpiry = new Date(Date.now() + 5 * 60 * 1000);
    await driver.save();

    if (useRealSMS()) {
      await sendSmsIndiaHubOtp({ phone, otp });
    }

    return handleResponse(res, 200, "OTP sent successfully", { phone });
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

/* ===============================
   VERIFY OTP (Login / Signup)
   NOTE: Phone verification does NOT mark driver admin-verified.
================================ */
export const verifyDriverOtp = async (req, res) => {
  try {
    const phone = normalizeDriverPhone(req.body?.phone);
    const otp = String(req.body?.otp || "").trim();

    if (!isValidDriverPhone(phone) || !otp) {
      return handleResponse(res, 400, "Mobile number and 4-digit OTP are required");
    }

    const driver = await Driver.findOne({
      phone,
      otp,
      otpExpiry: { $gt: Date.now() },
    }).select("+otp +otpExpiry");

    if (!driver) {
      return handleResponse(res, 400, "Invalid or expired OTP");
    }

    driver.phoneVerified = true;
    driver.otp = undefined;
    driver.otpExpiry = undefined;
    driver.lastLogin = new Date();

    const fcmTokenInput = String(req.body?.fcmToken || req.body?.token || "").trim();
    const platformInput = String(req.body?.platform || "web").trim().toLowerCase();
    if (fcmTokenInput) {
      if (platformInput === "web") {
        driver.fcmTokenWeb = fcmTokenInput;
      } else {
        driver.fcmToken = fcmTokenInput;
      }
      try {
        const PushToken = (await import("../modules/notifications/token.model.js")).default;
        await PushToken.findOneAndUpdate(
          { token: fcmTokenInput },
          {
            $set: {
              userId: driver._id,
              role: "driver",
              userModel: "Driver",
              token: fcmTokenInput,
              platform: ["web", "app", "ios", "android"].includes(platformInput)
                ? platformInput
                : "app",
              isActive: true,
              lastUsedAt: new Date(),
            },
          },
          { upsert: true, new: true, setDefaultsOnInsert: true },
        );
      } catch (err) {
        console.warn("[Driver] Failed to register PushToken:", err.message);
      }
    }

    await driver.save();

    const token = generateToken(driver);
    return handleResponse(res, 200, "Login successful", {
      token,
      driver: sanitizeDriver(driver),
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET PROFILE
================================ */
export const getDriverProfile = async (req, res) => {
  try {
    const driver = await Driver.findById(req.user.id).lean();
    if (!driver) {
      return handleResponse(res, 404, "Driver account not found");
    }
    return handleResponse(res, 200, "Driver profile fetched", sanitizeDriver(driver));
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   UPDATE PROFILE (Online toggle gated by admin verification)
================================ */
export const updateDriverProfile = async (req, res) => {
  try {
    const driver = await Driver.findById(req.user.id);
    if (!driver) {
      return handleResponse(res, 404, "Driver account not found");
    }

    const {
      name,
      email,
      address,
      city,
      currentArea,
      vehicleType,
      vehicleNumber,
      isOnline,
      lat,
      lng,
    } = req.body || {};

    if (isOnline !== undefined) {
      const wantsOnline = Boolean(isOnline);
      if (
        wantsOnline &&
        (driver.verificationStatus !== "approved" || !driver.isVerified || !driver.isActive)
      ) {
        return handleResponse(
          res,
          403,
          driver.verificationStatus === "pending"
            ? "Your documents are under admin review. You can go online once verified."
            : driver.verificationStatus === "rejected"
              ? `Verification rejected: ${driver.rejectionReason || "Please resubmit documents."}`
              : "Complete identity verification before going online.",
          { verificationStatus: driver.verificationStatus },
        );
      }
      driver.isOnline = wantsOnline;
    }

    if (name !== undefined && String(name).trim()) driver.name = String(name).trim();
    if (email !== undefined) driver.email = String(email).trim().toLowerCase();
    if (address !== undefined) driver.address = String(address).trim();
    if (city !== undefined) driver.city = String(city).trim();
    if (currentArea !== undefined) driver.currentArea = String(currentArea).trim();
    if (vehicleType !== undefined && String(vehicleType).trim()) {
      driver.vehicleType = String(vehicleType).trim();
    }
    if (vehicleNumber !== undefined) {
      driver.vehicleNumber = String(vehicleNumber).trim().toUpperCase();
    }

    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    if (Number.isFinite(parsedLat) && Number.isFinite(parsedLng)) {
      driver.location = {
        type: "Point",
        coordinates: [parsedLng, parsedLat],
      };
      driver.lastLocationAt = new Date();
    }

    await driver.save();
    return handleResponse(res, 200, "Profile updated", sanitizeDriver(driver));
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   SUBMIT / RESUBMIT VERIFICATION DOCUMENTS
================================ */
export const submitDriverVerification = async (req, res) => {
  try {
    const driver = await Driver.findById(req.user.id);
    if (!driver) {
      return handleResponse(res, 404, "Driver account not found");
    }

    if (driver.verificationStatus === "suspended") {
      return handleResponse(
        res,
        403,
        "Your driver account is currently suspended. Contact dispatch support.",
      );
    }

    const submissionData = await applyVerificationSubmission({
      existingDriver: driver,
      files: req.files || [],
      body: req.body || {},
      actorRole: "driver",
      actorId: driver._id,
    });

    Object.assign(driver, submissionData);
    await driver.save();

    const message =
      driver.verificationStatus === "pending"
        ? "Verification documents submitted for admin review."
        : "Details saved. Upload all required documents to submit for review.";

    return handleResponse(res, 200, message, sanitizeDriver(driver));
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

/* ===============================
   DELETE ACCOUNT
================================ */
export const deleteDriverAccount = async (req, res) => {
  try {
    const driver = await Driver.findByIdAndDelete(req.user.id);
    if (!driver) {
      return handleResponse(res, 404, "Driver account not found");
    }
    return handleResponse(res, 200, "Driver account deleted successfully");
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
