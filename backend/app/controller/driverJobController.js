import Driver from "../models/driver.js";
import LaundryBooking from "../models/laundryBooking.js";
import handleResponse from "../utils/helper.js";
import { sanitizeDriver } from "../services/driverVerificationService.js";

const PICKUP_STATUSES = ["pickup_assigned", "pickup_started"];
const DELIVERY_STATUSES = ["picked_up", "processing", "drop_assigned", "out_for_delivery"];

/* ===============================
   GET DRIVER JOBS (Pickups, Deliveries, Stats)
================================ */
export const getDriverJobs = async (req, res) => {
  try {
    const driver = await Driver.findById(req.user.id).lean();
    if (!driver) {
      return handleResponse(res, 404, "Driver not found");
    }

    const sanitized = sanitizeDriver(driver);
    const isVerifiedDriver = sanitized.verificationSummary?.isApprovedForJobs === true;

    if (!isVerifiedDriver) {
      return handleResponse(res, 200, "Driver verification pending", {
        verificationStatus: sanitized.verificationStatus,
        isVerified: false,
        isOnline: false,
        stats: { assigned: 0, pending: 0, done: 0 },
        pickups: [],
        deliveries: [],
      });
    }

    const [assignedBookings, openBookings, doneCount] = await Promise.all([
      LaundryBooking.find({
        driver: driver._id,
        status: { $in: [...PICKUP_STATUSES, ...DELIVERY_STATUSES] },
      })
        .sort({ updatedAt: -1 })
        .lean(),
      driver.isOnline
        ? LaundryBooking.find({
            status: "pending_assignment",
            driver: null,
            "declinedBy.driverId": { $ne: driver._id },
          })
            .sort({ createdAt: -1 })
            .limit(20)
            .lean()
        : Promise.resolve([]),
      LaundryBooking.countDocuments({
        driver: driver._id,
        status: "delivered",
      }),
    ]);

    const assignedPickups = assignedBookings.filter((b) => PICKUP_STATUSES.includes(b.status));
    const deliveries = assignedBookings.filter((b) => DELIVERY_STATUSES.includes(b.status));
    const pickups = [
      ...assignedPickups,
      ...openBookings.map((b) => ({ ...b, isAvailableBroadcast: true })),
    ];

    return handleResponse(res, 200, "Driver jobs fetched", {
      verificationStatus: sanitized.verificationStatus,
      isVerified: true,
      isOnline: Boolean(driver.isOnline),
      stats: {
        assigned: assignedBookings.length,
        pending: pickups.length + deliveries.length,
        done: doneCount,
      },
      pickups,
      deliveries,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ACCEPT OPEN PICKUP REQUEST
================================ */
export const acceptDriverJob = async (req, res) => {
  try {
    const { id } = req.params;
    const driver = await Driver.findById(req.user.id).select("payoutPerTrip isOnline").lean();
    if (!driver) {
      return handleResponse(res, 404, "Driver not found");
    }
    if (!driver.isOnline) {
      return handleResponse(res, 400, "Go online first to accept new requests");
    }

    const tripFee = Number(driver.payoutPerTrip || 40);
    const updated = await LaundryBooking.findOneAndUpdate(
      { _id: id, status: "pending_assignment", driver: null },
      {
        $set: {
          driver: req.user.id,
          status: "pickup_assigned",
          assignedAt: new Date(),
          driverTripFee: tripFee,
          driverEarning: tripFee,
        },
        $push: {
          statusHistory: {
            status: "pickup_assigned",
            note: "Accepted by driver",
            updatedByRole: "driver",
            updatedById: req.user.id,
            at: new Date(),
          },
        },
      },
      { new: true },
    ).lean();

    if (!updated) {
      return handleResponse(res, 409, "This pickup request is no longer available");
    }

    return handleResponse(res, 200, "Pickup job accepted", updated);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   DECLINE OPEN OR ASSIGNED JOB
================================ */
export const declineDriverJob = async (req, res) => {
  try {
    const { id } = req.params;
    const reason = String(req.body?.reason || "Driver declined").trim();
    const booking = await LaundryBooking.findById(id);

    if (!booking) {
      return handleResponse(res, 404, "Booking not found");
    }

    if (booking.status === "pending_assignment" && !booking.driver) {
      await LaundryBooking.updateOne(
        { _id: id },
        {
          $push: {
            declinedBy: {
              driverId: req.user.id,
              reason,
              declinedAt: new Date(),
            },
          },
        },
      );
      return handleResponse(res, 200, "Request declined");
    }

    if (String(booking.driver) === String(req.user.id) && booking.status === "pickup_assigned") {
      booking.driver = null;
      booking.status = "pending_assignment";
      booking.declinedBy.push({
        driverId: req.user.id,
        reason,
        declinedAt: new Date(),
      });
      booking.statusHistory.push({
        status: "pending_assignment",
        note: `Declined by driver: ${reason}`,
        updatedByRole: "driver",
        updatedById: req.user.id,
        at: new Date(),
      });
      await booking.save();
      return handleResponse(res, 200, "Job declined and returned to dispatch pool");
    }

    return handleResponse(res, 400, "This job cannot be declined in its current state");
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

const VALID_DRIVER_TRANSITIONS = Object.freeze({
  pickup_assigned: ["pickup_started"],
  pickup_started: ["picked_up"],
  picked_up: ["processing"],
  processing: ["out_for_delivery"],
  drop_assigned: ["out_for_delivery"],
  out_for_delivery: ["delivered"],
});

/* ===============================
   ADVANCE PICKUP / DROP STATUS
================================ */
export const updateDriverJobStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const nextStatus = String(req.body?.status || "").trim();
    const otp = String(req.body?.otp || "").trim();
    const note = String(req.body?.note || "").trim();
    const pickupWeightKg = Number(req.body?.pickupWeightKg);

    const booking = await LaundryBooking.findOne({ _id: id, driver: req.user.id });
    if (!booking) {
      return handleResponse(res, 404, "Job not found or not assigned to you");
    }

    const allowedNext = VALID_DRIVER_TRANSITIONS[booking.status] || [];
    if (!allowedNext.includes(nextStatus)) {
      return handleResponse(
        res,
        400,
        `Cannot move job from ${booking.status} to ${nextStatus}`,
      );
    }

    if (nextStatus === "picked_up" && otp && booking.pickupOtp && otp !== booking.pickupOtp) {
      return handleResponse(res, 400, "Invalid pickup OTP");
    }
    if (nextStatus === "delivered" && otp && booking.dropOtp && otp !== booking.dropOtp) {
      return handleResponse(res, 400, "Invalid delivery OTP");
    }

    booking.status = nextStatus;
    if (nextStatus === "picked_up") {
      booking.pickedUpAt = new Date();
      if (Number.isFinite(pickupWeightKg) && pickupWeightKg > 0) {
        booking.pickupWeightKg = pickupWeightKg;
      }
      if (note) booking.pickupNotes = note;
    } else if (nextStatus === "processing") {
      booking.processingAt = new Date();
    } else if (nextStatus === "delivered") {
      booking.deliveredAt = new Date();
      if (booking.paymentMode === "COD" && (req.body?.codCollected ?? true)) {
        booking.codCollected = true;
      }
    }

    booking.statusHistory.push({
      status: nextStatus,
      note: note || `Driver marked job as ${nextStatus.replace(/_/g, " ")}`,
      updatedByRole: "driver",
      updatedById: req.user.id,
      at: new Date(),
    });

    await booking.save();
    return handleResponse(res, 200, "Job status updated", booking);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET HISTORY & WEEKLY EARNINGS
================================ */
export const getDriverHistoryAndEarnings = async (req, res) => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [completedJobs, declinedCount] = await Promise.all([
      LaundryBooking.find({
        driver: req.user.id,
        status: "delivered",
      })
        .sort({ deliveredAt: -1, updatedAt: -1 })
        .limit(100)
        .lean(),
      LaundryBooking.countDocuments({
        "declinedBy.driverId": req.user.id,
      }),
    ]);

    const weeklyJobs = completedJobs.filter((job) => {
      const doneAt = new Date(job.deliveredAt || job.updatedAt || 0);
      return doneAt >= sevenDaysAgo;
    });

    const weeklyEarnings = weeklyJobs.reduce(
      (sum, job) => sum + Number(job.driverEarning || job.driverTripFee || 0),
      0,
    );
    const weeklyTripFees = weeklyJobs.reduce(
      (sum, job) => sum + Number(job.driverTripFee || 0),
      0,
    );
    const waitingToBePaid = completedJobs
      .filter((job) => !job.payoutSettled)
      .reduce((sum, job) => sum + Number(job.driverEarning || job.driverTripFee || 0), 0);

    const codPendingJobs = completedJobs.filter(
      (job) => job.paymentMode === "COD" && job.codCollected && !job.codDeposited,
    );
    const codCashToDeposit = codPendingJobs.reduce(
      (sum, job) => sum + Number(job.codAmount || job.totalAmount || 0),
      0,
    );

    const onTimeCount = completedJobs.filter((job) => job.onTime !== false).length;
    const onTimePercent =
      completedJobs.length > 0
        ? Math.round((onTimeCount / completedJobs.length) * 100)
        : null;

    return handleResponse(res, 200, "Driver history & earnings fetched", {
      weeklyEarnings,
      weeklyTripFees,
      weeklyTripCount: weeklyJobs.length,
      waitingToBePaid,
      jobsDone: completedJobs.length,
      onTimePercent,
      declinedCount,
      codCashToDeposit,
      codOrdersCount: codPendingJobs.length,
      completedJobs,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   UPDATE DRIVER LOCATION
================================ */
export const updateDriverLocation = async (req, res) => {
  try {
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    const currentArea = String(req.body?.currentArea || "").trim();
    const address = String(req.body?.address || "").trim();
    const city = String(req.body?.city || "").trim();

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return handleResponse(res, 400, "Valid latitude and longitude are required");
    }

    const updateFields = {
      location: { type: "Point", coordinates: [lng, lat] },
      lastLocationAt: new Date(),
    };
    if (currentArea) updateFields.currentArea = currentArea;
    if (address) updateFields.address = address;
    if (city) updateFields.city = city;

    const driver = await Driver.findByIdAndUpdate(
      req.user.id,
      { $set: updateFields },
      { new: true },
    ).lean();

    if (!driver) {
      return handleResponse(res, 404, "Driver not found");
    }

    return handleResponse(res, 200, "Location updated", sanitizeDriver(driver));
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
