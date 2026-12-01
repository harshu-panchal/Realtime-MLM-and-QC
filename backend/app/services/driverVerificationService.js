import Driver, { DRIVER_VEHICLE_TYPES } from "../models/driver.js";
import { uploadToCloudinary } from "./mediaService.js";

export const REQUIRED_DRIVER_DOCS = Object.freeze([
  "aadharFront",
  "panCard",
  "drivingLicense",
  "selfie",
]);

export const REQUIRED_DRIVER_FIELDS = Object.freeze([
  "name",
  "vehicleType",
  "vehicleNumber",
  "drivingLicenseNumber",
  "aadharNumber",
  "panNumber",
]);

export const DOC_FIELD_TO_CHECK_KEY = Object.freeze({
  aadharFront: "aadhar",
  aadharBack: "aadhar",
  panCard: "pan",
  drivingLicense: "drivingLicense",
  vehicleRc: "vehicleRc",
  selfie: "selfie",
});

export function normalizeDriverPhone(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits;
}

export function isValidDriverPhone(phone) {
  return /^\d{10}$/.test(normalizeDriverPhone(phone));
}

export function computeDriverVerificationSummary(driver) {
  const docs = driver?.documents || {};
  const missingDocs = REQUIRED_DRIVER_DOCS.filter((key) => !String(docs[key] || "").trim());
  const missingFields = REQUIRED_DRIVER_FIELDS.filter((key) => !String(driver?.[key] || "").trim());

  const completedDocsCount = REQUIRED_DRIVER_DOCS.length - missingDocs.length;
  const totalRequiredDocs = REQUIRED_DRIVER_DOCS.length;
  const isReadyForReview = missingDocs.length === 0 && missingFields.length === 0;
  const verificationStatus = driver?.verificationStatus || (driver?.isVerified ? "approved" : "incomplete");

  return {
    verificationStatus,
    completedDocsCount,
    totalRequiredDocs,
    missingDocs,
    missingFields,
    isReadyForReview,
    isApprovedForJobs:
      verificationStatus === "approved" &&
      driver?.isVerified === true &&
      driver?.isActive === true,
  };
}

export function sanitizeDriver(driverDoc) {
  if (!driverDoc) return null;
  const plain = typeof driverDoc.toObject === "function" ? driverDoc.toObject() : { ...driverDoc };
  delete plain.otp;
  delete plain.otpExpiry;
  plain.verificationSummary = computeDriverVerificationSummary(plain);
  return plain;
}

function isSafeHttpUrl(val) {
  return /^https?:\/\//i.test(String(val || "").trim());
}

/**
 * Processes uploaded files + URLs + vehicle/KYC fields from a signup or verification submission.
 * Updates documentChecks and computes whether verificationStatus is "pending" or "incomplete".
 */
export async function applyVerificationSubmission({
  existingDriver = null,
  files = [],
  body = {},
  actorRole = "driver",
  actorId = null,
}) {
  const nextDocs = {
    aadharFront: existingDriver?.documents?.aadharFront || "",
    aadharBack: existingDriver?.documents?.aadharBack || "",
    panCard: existingDriver?.documents?.panCard || "",
    drivingLicense: existingDriver?.documents?.drivingLicense || "",
    vehicleRc: existingDriver?.documents?.vehicleRc || "",
    selfie: existingDriver?.documents?.selfie || "",
  };

  const nextChecks = {
    aadhar: { ...(existingDriver?.documentChecks?.aadhar || { status: "pending", note: "" }) },
    pan: { ...(existingDriver?.documentChecks?.pan || { status: "pending", note: "" }) },
    drivingLicense: { ...(existingDriver?.documentChecks?.drivingLicense || { status: "pending", note: "" }) },
    vehicleRc: { ...(existingDriver?.documentChecks?.vehicleRc || { status: "pending", note: "" }) },
    selfie: { ...(existingDriver?.documentChecks?.selfie || { status: "pending", note: "" }) },
  };

  const updatedDocCheckKeys = new Set();

  if (Array.isArray(files)) {
    for (const file of files) {
      const field = file?.fieldname;
      if (!field) continue;

      if (field === "selfie" || field === "profileImage") {
        const url = await uploadToCloudinary(file.buffer, "driver/profiles", {
          mimeType: file.mimetype,
          resourceType: "image",
        });
        nextDocs.selfie = url;
        updatedDocCheckKeys.add("selfie");
      } else if (Object.prototype.hasOwnProperty.call(nextDocs, field)) {
        const url = await uploadToCloudinary(file.buffer, "driver/documents", {
          mimeType: file.mimetype,
          resourceType: file.mimetype?.startsWith("image/") ? "image" : "auto",
        });
        nextDocs[field] = url;
        const checkKey = DOC_FIELD_TO_CHECK_KEY[field];
        if (checkKey) updatedDocCheckKeys.add(checkKey);
      }
    }
  }

  const urlFieldAliases = {
    aadharFront: ["aadharFrontUrl", "aadharFront", "aadharUrl"],
    aadharBack: ["aadharBackUrl", "aadharBack"],
    panCard: ["panCardUrl", "panCard", "panUrl"],
    drivingLicense: ["drivingLicenseUrl", "drivingLicense", "dlUrl"],
    vehicleRc: ["vehicleRcUrl", "vehicleRc"],
    selfie: ["selfieUrl", "selfie", "profileImageUrl", "profileImage"],
  };

  for (const [docKey, aliases] of Object.entries(urlFieldAliases)) {
    for (const alias of aliases) {
      const raw = body?.[alias];
      if (isSafeHttpUrl(raw)) {
        const trimmed = String(raw).trim();
        if (trimmed !== nextDocs[docKey]) {
          nextDocs[docKey] = trimmed;
          const checkKey = DOC_FIELD_TO_CHECK_KEY[docKey];
          if (checkKey) updatedDocCheckKeys.add(checkKey);
        }
        break;
      }
    }
  }

  for (const checkKey of updatedDocCheckKeys) {
    nextChecks[checkKey] = { status: "pending", note: "" };
  }

  const nextVehicleType = DRIVER_VEHICLE_TYPES.includes(String(body.vehicleType || "").trim())
    ? String(body.vehicleType).trim()
    : existingDriver?.vehicleType || "two_wheeler";

  const fields = {
    name: body.name !== undefined ? String(body.name || "").trim() : existingDriver?.name || "",
    email: body.email !== undefined ? String(body.email || "").trim().toLowerCase() : existingDriver?.email || "",
    address: body.address !== undefined ? String(body.address || "").trim() : existingDriver?.address || "",
    city: body.city !== undefined ? String(body.city || "").trim() : existingDriver?.city || "",
    vehicleType: nextVehicleType,
    vehicleNumber: body.vehicleNumber !== undefined
      ? String(body.vehicleNumber || "").trim().toUpperCase()
      : existingDriver?.vehicleNumber || "",
    drivingLicenseNumber: body.drivingLicenseNumber !== undefined
      ? String(body.drivingLicenseNumber || "").trim().toUpperCase()
      : existingDriver?.drivingLicenseNumber || "",
    aadharNumber: body.aadharNumber !== undefined
      ? String(body.aadharNumber || "").trim()
      : existingDriver?.aadharNumber || "",
    panNumber: body.panNumber !== undefined
      ? String(body.panNumber || "").trim().toUpperCase()
      : existingDriver?.panNumber || "",
    profileImage: nextDocs.selfie || existingDriver?.profileImage || "",
    documents: nextDocs,
    documentChecks: nextChecks,
  };

  const summary = computeDriverVerificationSummary({ ...fields, documents: nextDocs });

  const previousRejected = Array.isArray(existingDriver?.rejectedFields)
    ? existingDriver.rejectedFields
    : [];
  const remainingRejectedFields = previousRejected.filter(
    (fieldKey) => !updatedDocCheckKeys.has(fieldKey),
  );

  // If already approved and only minor details aren't changing docs, keep approved unless docs changed
  let nextVerificationStatus = existingDriver?.verificationStatus || "incomplete";
  let nextIsVerified = existingDriver?.isVerified === true;
  let nextIsActive = existingDriver?.isActive === true;

  if (existingDriver?.verificationStatus !== "approved" || updatedDocCheckKeys.size > 0) {
    nextVerificationStatus = summary.isReadyForReview ? "pending" : "incomplete";
    nextIsVerified = false;
    nextIsActive = false;
  }

  const timeline = Array.isArray(existingDriver?.verificationTimeline)
    ? [...existingDriver.verificationTimeline]
    : [];

  if (nextVerificationStatus === "pending") {
    timeline.push({
      status: existingDriver?.verificationStatus === "rejected" ? "resubmitted" : "pending",
      note:
        existingDriver?.verificationStatus === "rejected"
          ? "Driver re-submitted updated documents for verification"
          : "Driver submitted identity and vehicle documents for verification",
      actorRole,
      actorId,
      createdAt: new Date(),
    });
  }

  return {
    ...fields,
    verificationStatus: nextVerificationStatus,
    isVerified: nextIsVerified,
    isActive: nextIsActive,
    isOnline: nextIsVerified ? Boolean(existingDriver?.isOnline) : false,
    rejectedFields: nextVerificationStatus === "pending" ? [] : remainingRejectedFields,
    rejectionReason: nextVerificationStatus === "pending" ? "" : existingDriver?.rejectionReason || "",
    submittedAt: nextVerificationStatus === "pending" ? new Date() : existingDriver?.submittedAt || null,
    verificationTimeline: timeline,
  };
}

export async function getDriverStatusCounts() {
  const rows = await Driver.aggregate([
    { $group: { _id: "$verificationStatus", count: { $sum: 1 } } },
  ]);
  const counts = {
    all: 0,
    incomplete: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
  };
  for (const row of rows) {
    if (row?._id && Object.prototype.hasOwnProperty.call(counts, row._id)) {
      counts[row._id] = row.count;
    }
    counts.all += row?.count || 0;
  }
  return counts;
}
