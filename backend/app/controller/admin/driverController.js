import mongoose from "mongoose";
import Driver from "../../models/driver.js";
import LaundryBooking from "../../models/laundryBooking.js";
import handleResponse from "../../utils/helper.js";
import getPagination from "../../utils/pagination.js";
import { buildSearchRegex } from "../../utils/regex.js";
import {
  getDriverStatusCounts,
  sanitizeDriver,
} from "../../services/driverVerificationService.js";

/* ===============================
   ADMIN: LIST DRIVERS + COUNTS
================================ */
export const getAdminDrivers = async (req, res) => {
  try {
    const {
      verificationStatus = "all",
      onlineStatus = "all",
      search = "",
    } = req.query;

    const { page, limit, skip } = getPagination(req, {
      defaultLimit: 25,
      maxLimit: 200,
    });

    const query = {};
    if (
      ["incomplete", "pending", "approved", "rejected", "suspended"].includes(
        verificationStatus,
      )
    ) {
      query.verificationStatus = verificationStatus;
    }

    if (onlineStatus === "online") {
      query.isOnline = true;
    } else if (onlineStatus === "offline") {
      query.isOnline = false;
    }

    const trimmedSearch = String(search || "").trim();
    if (trimmedSearch) {
      const safe = buildSearchRegex(trimmedSearch, { anchored: false });
      query.$or = [
        { name: safe },
        { phone: safe },
        { vehicleNumber: safe },
        { city: safe },
        { currentArea: safe },
      ];
    }

    const [drivers, total, counts] = await Promise.all([
      Driver.find(query)
        .sort({ submittedAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Driver.countDocuments(query),
      getDriverStatusCounts(),
    ]);

    return handleResponse(res, 200, "Drivers fetched successfully", {
      items: drivers.map(sanitizeDriver),
      counts,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ADMIN: GET SINGLE DRIVER DETAIL
================================ */
export const getAdminDriverDetail = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return handleResponse(res, 400, "Invalid driver ID");
    }

    const [driver, completedJobsCount, activeJobsCount] = await Promise.all([
      Driver.findById(id).lean(),
      LaundryBooking.countDocuments({ driver: id, status: "delivered" }),
      LaundryBooking.countDocuments({
        driver: id,
        status: {
          $in: [
            "pickup_assigned",
            "pickup_started",
            "picked_up",
            "processing",
            "drop_assigned",
            "out_for_delivery",
          ],
        },
      }),
    ]);

    if (!driver) {
      return handleResponse(res, 404, "Driver not found");
    }

    return handleResponse(res, 200, "Driver detail fetched", {
      ...sanitizeDriver(driver),
      stats: {
        completedJobsCount,
        activeJobsCount,
      },
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ADMIN: APPROVE & VERIFY DRIVER
================================ */
export const approveAdminDriver = async (req, res) => {
  try {
    const { id } = req.params;
    const driver = await Driver.findById(id);
    if (!driver) {
      return handleResponse(res, 404, "Driver not found");
    }

    const note = String(req.body?.note || "Documents verified and approved by admin").trim();
    const payoutPerTrip = Number(req.body?.payoutPerTrip);

    const checkKeys = ["aadhar", "pan", "drivingLicense", "vehicleRc", "selfie"];
    driver.documentChecks = driver.documentChecks || {};
    for (const key of checkKeys) {
      driver.documentChecks[key] = {
        status: "approved",
        note: "",
      };
    }

    driver.verificationStatus = "approved";
    driver.isVerified = true;
    driver.isActive = true;
    driver.rejectionReason = "";
    driver.rejectedFields = [];
    driver.suspensionReason = "";
    driver.verificationNote = note;
    driver.reviewedAt = new Date();
    driver.reviewedBy = req.user.id;
    if (Number.isFinite(payoutPerTrip) && payoutPerTrip >= 0) {
      driver.payoutPerTrip = payoutPerTrip;
    }

    driver.verificationTimeline.push({
      status: "approved",
      note,
      actorRole: "admin",
      actorId: req.user.id,
      createdAt: new Date(),
    });

    await driver.save();
    return handleResponse(res, 200, "Driver approved and verified", sanitizeDriver(driver));
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ADMIN: REJECT DRIVER VERIFICATION
================================ */
export const rejectAdminDriver = async (req, res) => {
  try {
    const { id } = req.params;
    const reason = String(req.body?.reason || "").trim();
    const rejectedFields = Array.isArray(req.body?.rejectedFields)
      ? req.body.rejectedFields.map((f) => String(f).trim()).filter(Boolean)
      : [];
    const documentNotes = req.body?.documentNotes || {};

    if (!reason) {
      return handleResponse(res, 400, "Rejection reason is required");
    }

    const driver = await Driver.findById(id);
    if (!driver) {
      return handleResponse(res, 404, "Driver not found");
    }

    driver.documentChecks = driver.documentChecks || {};
    const checkKeys = ["aadhar", "pan", "drivingLicense", "vehicleRc", "selfie"];
    for (const key of checkKeys) {
      if (rejectedFields.includes(key)) {
        driver.documentChecks[key] = {
          status: "rejected",
          note: String(documentNotes[key] || reason).trim(),
        };
      } else if (driver.documentChecks[key]?.status !== "approved") {
        driver.documentChecks[key] = {
          status: rejectedFields.length === 0 ? "rejected" : "approved",
          note: "",
        };
      }
    }

    driver.verificationStatus = "rejected";
    driver.isVerified = false;
    driver.isActive = false;
    driver.isOnline = false;
    driver.rejectionReason = reason;
    driver.rejectedFields = rejectedFields;
    driver.verificationNote = reason;
    driver.reviewedAt = new Date();
    driver.reviewedBy = req.user.id;

    driver.verificationTimeline.push({
      status: "rejected",
      note: reason,
      actorRole: "admin",
      actorId: req.user.id,
      createdAt: new Date(),
    });

    await driver.save();
    return handleResponse(res, 200, "Driver verification rejected", sanitizeDriver(driver));
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ADMIN: SUSPEND / REACTIVATE DRIVER
================================ */
export const suspendAdminDriver = async (req, res) => {
  try {
    const { id } = req.params;
    const reason = String(req.body?.reason || "Suspended by admin").trim();
    const driver = await Driver.findById(id);
    if (!driver) {
      return handleResponse(res, 404, "Driver not found");
    }

    if (driver.verificationStatus !== "suspended") {
      driver.statusBeforeSuspension = driver.verificationStatus;
    }
    driver.verificationStatus = "suspended";
    driver.isActive = false;
    driver.isOnline = false;
    driver.suspensionReason = reason;
    driver.reviewedAt = new Date();
    driver.reviewedBy = req.user.id;

    driver.verificationTimeline.push({
      status: "suspended",
      note: reason,
      actorRole: "admin",
      actorId: req.user.id,
      createdAt: new Date(),
    });

    await driver.save();
    return handleResponse(res, 200, "Driver suspended", sanitizeDriver(driver));
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const reactivateAdminDriver = async (req, res) => {
  try {
    const { id } = req.params;
    const driver = await Driver.findById(id);
    if (!driver) {
      return handleResponse(res, 404, "Driver not found");
    }

    const restoredStatus = driver.statusBeforeSuspension || (driver.isVerified ? "approved" : "pending");
    driver.verificationStatus = restoredStatus;
    driver.isVerified = restoredStatus === "approved";
    driver.isActive = restoredStatus === "approved";
    driver.statusBeforeSuspension = null;
    driver.suspensionReason = "";
    driver.reviewedAt = new Date();
    driver.reviewedBy = req.user.id;

    driver.verificationTimeline.push({
      status: restoredStatus,
      note: "Driver account reactivated by admin",
      actorRole: "admin",
      actorId: req.user.id,
      createdAt: new Date(),
    });

    await driver.save();
    return handleResponse(res, 200, "Driver reactivated", sanitizeDriver(driver));
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const deleteAdminDriver = async (req, res) => {
  try {
    const { id } = req.params;
    const driver = await Driver.findByIdAndDelete(id);
    if (!driver) {
      return handleResponse(res, 404, "Driver not found");
    }
    return handleResponse(res, 200, "Driver deleted permanently");
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ADMIN: LAUNDRY PICKUP & DROP BOOKINGS
================================ */
export const getAdminLaundryBookings = async (req, res) => {
  try {
    const { status = "all", search = "" } = req.query;
    const { page, limit, skip } = getPagination(req, { defaultLimit: 25, maxLimit: 100 });

    const query = {};
    if (status && status !== "all") {
      query.status = status;
    }

    const trimmedSearch = String(search || "").trim();
    if (trimmedSearch) {
      const safe = buildSearchRegex(trimmedSearch, { anchored: false });
      query.$or = [
        { bookingNumber: safe },
        { customerName: safe },
        { customerPhone: safe },
        { serviceName: safe },
      ];
    }

    const [items, total] = await Promise.all([
      LaundryBooking.find(query)
        .populate("driver", "name phone vehicleType vehicleNumber isOnline verificationStatus")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      LaundryBooking.countDocuments(query),
    ]);

    return handleResponse(res, 200, "Laundry bookings fetched", {
      items,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const createAdminLaundryBooking = async (req, res) => {
  try {
    const {
      customerName,
      customerPhone,
      pickupAddress = {},
      dropAddress = {},
      serviceCategory = null,
      serviceName = "Wash & Fold",
      items = [],
      totalAmount = 0,
      paymentMode = "COD",
      driverId = null,
      driverTripFee = 40,
      pickupSlot = "",
      dropSlot = "",
    } = req.body || {};

    if (!customerName || !customerPhone) {
      return handleResponse(res, 400, "Customer name and phone are required");
    }

    let assignedDriver = null;
    if (driverId) {
      assignedDriver = await Driver.findById(driverId).lean();
      if (!assignedDriver || assignedDriver.verificationStatus !== "approved" || !assignedDriver.isActive) {
        return handleResponse(res, 400, "Selected driver is not verified or active");
      }
    }

    const bookingNumber = `LND-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    const parsedTotal = Math.max(0, Number(totalAmount) || 0);
    const parsedTripFee = Math.max(0, Number(driverTripFee) || 40);
    const initialStatus = assignedDriver ? "pickup_assigned" : "pending_assignment";

    const booking = await LaundryBooking.create({
      bookingNumber,
      customerName: String(customerName).trim(),
      customerPhone: String(customerPhone).trim(),
      pickupAddress,
      dropAddress: Object.keys(dropAddress).length ? dropAddress : pickupAddress,
      serviceCategory: serviceCategory || null,
      serviceName: String(serviceName || "Laundry Service").trim(),
      items: Array.isArray(items) ? items : [],
      totalAmount: parsedTotal,
      paymentMode: paymentMode === "ONLINE" ? "ONLINE" : "COD",
      codAmount: paymentMode === "COD" ? parsedTotal : 0,
      driver: assignedDriver ? assignedDriver._id : null,
      driverTripFee: parsedTripFee,
      driverEarning: parsedTripFee,
      pickupSlot: String(pickupSlot || "").trim(),
      dropSlot: String(dropSlot || "").trim(),
      status: initialStatus,
      assignedAt: assignedDriver ? new Date() : null,
      statusHistory: [
        {
          status: initialStatus,
          note: assignedDriver
            ? `Created and assigned to ${assignedDriver.name}`
            : "Created by admin for pickup broadcast",
          updatedByRole: "admin",
          updatedById: req.user.id,
          at: new Date(),
        },
      ],
    });

    return handleResponse(res, 201, "Laundry booking created", booking);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const assignAdminLaundryBooking = async (req, res) => {
  try {
    const { id } = req.params;
    const { driverId } = req.body || {};

    const driver = await Driver.findById(driverId).lean();
    if (!driver || driver.verificationStatus !== "approved" || !driver.isActive) {
      return handleResponse(res, 400, "Driver must be verified and active to receive jobs");
    }

    const booking = await LaundryBooking.findById(id);
    if (!booking) {
      return handleResponse(res, 404, "Laundry booking not found");
    }

    const nextStatus = ["processing", "picked_up"].includes(booking.status)
      ? "drop_assigned"
      : "pickup_assigned";

    booking.driver = driver._id;
    booking.status = nextStatus;
    booking.assignedAt = new Date();
    booking.statusHistory.push({
      status: nextStatus,
      note: `Assigned to driver ${driver.name} by admin`,
      updatedByRole: "admin",
      updatedById: req.user.id,
      at: new Date(),
    });
    await booking.save();

    return handleResponse(res, 200, "Driver assigned to booking", booking);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const updateAdminLaundryBookingStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const nextStatus = String(req.body?.status || "").trim();
    const note = String(req.body?.note || "").trim();

    const booking = await LaundryBooking.findById(id);
    if (!booking) {
      return handleResponse(res, 404, "Laundry booking not found");
    }

    booking.status = nextStatus;
    if (nextStatus === "processing") booking.processingAt = new Date();
    if (nextStatus === "delivered") booking.deliveredAt = new Date();

    booking.statusHistory.push({
      status: nextStatus,
      note: note || `Updated to ${nextStatus} by admin`,
      updatedByRole: "admin",
      updatedById: req.user.id,
      at: new Date(),
    });

    await booking.save();
    return handleResponse(res, 200, "Booking status updated", booking);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const settleAdminLaundryBooking = async (req, res) => {
  try {
    const { id } = req.params;
    const { settlePayout = true, markCodDeposited = false } = req.body || {};

    const booking = await LaundryBooking.findById(id);
    if (!booking) {
      return handleResponse(res, 404, "Laundry booking not found");
    }

    if (settlePayout) booking.payoutSettled = true;
    if (markCodDeposited && booking.paymentMode === "COD") booking.codDeposited = true;

    await booking.save();
    return handleResponse(res, 200, "Booking settlement updated", booking);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
