import { jest } from "@jest/globals";
import mongoose from "mongoose";

const mockDriverFindOne = jest.fn();
const mockDriverCreate = jest.fn();
const mockDriverFindById = jest.fn();
const mockDriverFindByIdAndUpdate = jest.fn();
const mockDriverFindByIdAndDelete = jest.fn();
const mockDriverAggregate = jest.fn();
const mockDriverFind = jest.fn();
const mockDriverCountDocuments = jest.fn();

const mockBookingFind = jest.fn();
const mockBookingFindById = jest.fn();
const mockBookingFindOne = jest.fn();
const mockBookingFindOneAndUpdate = jest.fn();
const mockBookingUpdateOne = jest.fn();
const mockBookingCountDocuments = jest.fn();
const mockBookingCreate = jest.fn();

const mockUploadToCloudinary = jest.fn();
const mockGenerateOTP = jest.fn(() => "4321");
const mockSendSms = jest.fn();

jest.unstable_mockModule("../app/models/driver.js", () => ({
  DRIVER_VERIFICATION_STATUSES: ["incomplete", "pending", "approved", "rejected", "suspended"],
  DRIVER_DOC_CHECK_STATUSES: ["pending", "approved", "rejected"],
  DRIVER_VEHICLE_TYPES: [
    "two_wheeler",
    "three_wheeler",
    "four_wheeler",
    "van",
    "bike",
    "scooter",
    "cycle",
  ],
  default: {
    findOne: mockDriverFindOne,
    create: mockDriverCreate,
    findById: mockDriverFindById,
    findByIdAndUpdate: mockDriverFindByIdAndUpdate,
    findByIdAndDelete: mockDriverFindByIdAndDelete,
    aggregate: mockDriverAggregate,
    find: mockDriverFind,
    countDocuments: mockDriverCountDocuments,
  },
}));

jest.unstable_mockModule("../app/models/laundryBooking.js", () => ({
  LAUNDRY_BOOKING_STATUSES: [
    "pending_assignment",
    "pickup_assigned",
    "pickup_started",
    "picked_up",
    "processing",
    "drop_assigned",
    "out_for_delivery",
    "delivered",
    "cancelled",
  ],
  default: {
    find: mockBookingFind,
    findById: mockBookingFindById,
    findOne: mockBookingFindOne,
    findOneAndUpdate: mockBookingFindOneAndUpdate,
    updateOne: mockBookingUpdateOne,
    countDocuments: mockBookingCountDocuments,
    create: mockBookingCreate,
  },
}));

jest.unstable_mockModule("../app/services/mediaService.js", () => ({
  uploadToCloudinary: mockUploadToCloudinary,
}));

jest.unstable_mockModule("../app/utils/otp.js", () => ({
  generateOTP: mockGenerateOTP,
  useRealSMS: () => false,
}));

jest.unstable_mockModule("../app/services/smsIndiaHubService.js", () => ({
  sendSmsIndiaHubOtp: mockSendSms,
}));

const {
  sendDriverSignupOtp,
  verifyDriverOtp,
  updateDriverProfile,
  submitDriverVerification,
} = await import("../app/controller/driverAuthController.js");

const {
  approveAdminDriver,
  rejectAdminDriver,
  suspendAdminDriver,
  reactivateAdminDriver,
} = await import("../app/controller/admin/driverController.js");

const {
  getDriverJobs,
  acceptDriverJob,
  updateDriverJobStatus,
  getDriverHistoryAndEarnings,
} = await import("../app/controller/driverJobController.js");

function makeRes() {
  const res = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

function makeChain(result) {
  return {
    sort: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    populate: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(result),
  };
}

function makeDoc(data) {
  const doc = {
    ...data,
    save: jest.fn(async () => doc),
    toObject() {
      const copy = { ...this };
      delete copy.save;
      delete copy.toObject;
      return copy;
    },
  };
  return doc;
}

describe("Laundry Driver Verification & Pickup/Drop Lifecycle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.JWT_SECRET = "test-driver-secret";
  });

  test("signup and OTP verification keep driver unverified until Admin approves", async () => {
    const driverId = new mongoose.Types.ObjectId();
    mockDriverFindOne.mockResolvedValueOnce(null);
    mockDriverCreate.mockImplementationOnce(async (payload) =>
      makeDoc({ _id: driverId, ...payload }),
    );

    const signupRes = makeRes();
    await sendDriverSignupOtp(
      {
        body: {
          name: "Rohan Verma",
          phone: "9876543210",
          vehicleType: "two_wheeler",
          vehicleNumber: "mp09ab1234",
        },
        files: [],
      },
      signupRes,
    );

    expect(signupRes.statusCode).toBe(200);
    expect(mockDriverCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Rohan Verma",
        phone: "9876543210",
        verificationStatus: "incomplete",
        isVerified: false,
        isActive: false,
      }),
    );

    const pendingOtpDoc = makeDoc({
      _id: driverId,
      name: "Rohan Verma",
      phone: "9876543210",
      verificationStatus: "pending",
      isVerified: false,
      isActive: false,
      isOnline: false,
      phoneVerified: false,
      documents: {
        aadharFront: "https://cdn.example.com/a1.jpg",
        panCard: "https://cdn.example.com/pan.jpg",
        drivingLicense: "https://cdn.example.com/dl.jpg",
        selfie: "https://cdn.example.com/selfie.jpg",
      },
      vehicleType: "two_wheeler",
      vehicleNumber: "MP09AB1234",
      drivingLicenseNumber: "DL12345",
      aadharNumber: "123456789012",
      panNumber: "ABCDE1234F",
      otp: "4321",
      otpExpiry: new Date(Date.now() + 60000),
    });
    mockDriverFindOne.mockReturnValueOnce({
      select: jest.fn().mockResolvedValue(pendingOtpDoc),
    });

    const verifyRes = makeRes();
    await verifyDriverOtp(
      { body: { phone: "9876543210", otp: "4321" } },
      verifyRes,
    );

    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.body.result.token).toBeTruthy();
    expect(verifyRes.body.result.driver.phoneVerified).toBe(true);
    expect(verifyRes.body.result.driver.isVerified).toBe(false);
    expect(verifyRes.body.result.driver.verificationStatus).toBe("pending");
  });

  test("unverified driver cannot go online and receives empty jobs with isVerified: false", async () => {
    const driverId = new mongoose.Types.ObjectId();
    const pendingDriver = makeDoc({
      _id: driverId,
      name: "Rohan Verma",
      phone: "9876543210",
      verificationStatus: "pending",
      isVerified: false,
      isActive: false,
      isOnline: false,
    });

    mockDriverFindById.mockResolvedValueOnce(pendingDriver);
    const onlineRes = makeRes();
    await updateDriverProfile(
      { user: { id: driverId }, body: { isOnline: true } },
      onlineRes,
    );
    expect(onlineRes.statusCode).toBe(403);
    expect(onlineRes.body.message).toMatch(/under admin review/i);

    mockDriverFindById.mockReturnValueOnce(
      makeChain({
        _id: driverId,
        verificationStatus: "pending",
        isVerified: false,
        isActive: false,
      }),
    );
    const jobsRes = makeRes();
    await getDriverJobs({ user: { id: driverId } }, jobsRes);
    expect(jobsRes.statusCode).toBe(200);
    expect(jobsRes.body.result.isVerified).toBe(false);
    expect(jobsRes.body.result.pickups).toEqual([]);
    expect(jobsRes.body.result.deliveries).toEqual([]);
  });

  test("Admin reject -> Driver document resubmit -> Admin approve -> Suspend & Reactivate flow", async () => {
    const driverId = new mongoose.Types.ObjectId();
    const adminId = new mongoose.Types.ObjectId();

    const driverDoc = makeDoc({
      _id: driverId,
      name: "Rohan Verma",
      phone: "9876543210",
      vehicleType: "two_wheeler",
      vehicleNumber: "MP09AB1234",
      drivingLicenseNumber: "DL-9988",
      aadharNumber: "111122223333",
      panNumber: "ABCDE1234F",
      documents: {
        aadharFront: "https://cdn.example.com/a1.jpg",
        panCard: "https://cdn.example.com/pan.jpg",
        drivingLicense: "https://cdn.example.com/dl-old.jpg",
        selfie: "https://cdn.example.com/selfie.jpg",
      },
      documentChecks: {
        aadhar: { status: "pending", note: "" },
        pan: { status: "pending", note: "" },
        drivingLicense: { status: "pending", note: "" },
        vehicleRc: { status: "pending", note: "" },
        selfie: { status: "pending", note: "" },
      },
      verificationStatus: "pending",
      isVerified: false,
      isActive: false,
      isOnline: false,
      rejectedFields: [],
      verificationTimeline: [],
    });

    // Empty reason rejected
    const badRejectRes = makeRes();
    await rejectAdminDriver(
      { params: { id: driverId }, user: { id: adminId }, body: { reason: "" } },
      badRejectRes,
    );
    expect(badRejectRes.statusCode).toBe(400);

    // Admin rejects drivingLicense
    mockDriverFindById.mockResolvedValueOnce(driverDoc);
    const rejectRes = makeRes();
    await rejectAdminDriver(
      {
        params: { id: driverId },
        user: { id: adminId },
        body: {
          reason: "Driving License image is blurry",
          rejectedFields: ["drivingLicense"],
          documentNotes: { drivingLicense: "Re-upload clear front side" },
        },
      },
      rejectRes,
    );

    expect(rejectRes.statusCode).toBe(200);
    expect(driverDoc.verificationStatus).toBe("rejected");
    expect(driverDoc.isVerified).toBe(false);
    expect(driverDoc.rejectedFields).toEqual(["drivingLicense"]);
    expect(driverDoc.documentChecks.drivingLicense).toEqual({
      status: "rejected",
      note: "Re-upload clear front side",
    });

    // Driver resubmits updated drivingLicense file
    mockUploadToCloudinary.mockResolvedValueOnce("https://cdn.example.com/dl-clear.jpg");
    mockDriverFindById.mockResolvedValueOnce(driverDoc);
    const resubmitRes = makeRes();
    await submitDriverVerification(
      {
        user: { id: driverId },
        body: {},
        files: [
          {
            fieldname: "drivingLicense",
            buffer: Buffer.from("img"),
            mimetype: "image/jpeg",
          },
        ],
      },
      resubmitRes,
    );

    expect(resubmitRes.statusCode).toBe(200);
    expect(driverDoc.verificationStatus).toBe("pending");
    expect(driverDoc.rejectedFields).toEqual([]);
    expect(driverDoc.rejectionReason).toBe("");
    expect(driverDoc.documentChecks.drivingLicense).toEqual({ status: "pending", note: "" });
    expect(driverDoc.documents.drivingLicense).toBe("https://cdn.example.com/dl-clear.jpg");
    expect(driverDoc.verificationTimeline.at(-1).status).toBe("resubmitted");

    // Admin approves driver
    mockDriverFindById.mockResolvedValueOnce(driverDoc);
    const approveRes = makeRes();
    await approveAdminDriver(
      {
        params: { id: driverId },
        user: { id: adminId },
        body: { note: "All KYC valid", payoutPerTrip: 55 },
      },
      approveRes,
    );

    expect(approveRes.statusCode).toBe(200);
    expect(driverDoc.verificationStatus).toBe("approved");
    expect(driverDoc.isVerified).toBe(true);
    expect(driverDoc.isActive).toBe(true);
    expect(driverDoc.payoutPerTrip).toBe(55);
    expect(driverDoc.documentChecks.drivingLicense.status).toBe("approved");

    // Admin suspends and reactivates
    mockDriverFindById.mockResolvedValueOnce(driverDoc);
    const suspendRes = makeRes();
    await suspendAdminDriver(
      { params: { id: driverId }, user: { id: adminId }, body: { reason: "COD delay" } },
      suspendRes,
    );
    expect(suspendRes.statusCode).toBe(200);
    expect(driverDoc.verificationStatus).toBe("suspended");
    expect(driverDoc.isActive).toBe(false);
    expect(driverDoc.statusBeforeSuspension).toBe("approved");

    mockDriverFindById.mockResolvedValueOnce(driverDoc);
    const reactivateRes = makeRes();
    await reactivateAdminDriver({ params: { id: driverId }, user: { id: adminId } }, reactivateRes);
    expect(reactivateRes.statusCode).toBe(200);
    expect(driverDoc.verificationStatus).toBe("approved");
    expect(driverDoc.isVerified).toBe(true);
    expect(driverDoc.isActive).toBe(true);
  });

  test("Driver accepts pickup, progresses status with OTP/COD checks, and computes history earnings", async () => {
    const driverId = new mongoose.Types.ObjectId();
    const bookingId = new mongoose.Types.ObjectId();

    mockDriverFindById.mockReturnValueOnce(
      makeChain({ _id: driverId, payoutPerTrip: 50, isOnline: true }),
    );
    mockBookingFindOneAndUpdate.mockReturnValueOnce(
      makeChain({
        _id: bookingId,
        bookingNumber: "LND-100001",
        status: "pickup_assigned",
        driver: driverId,
        driverTripFee: 50,
        driverEarning: 50,
      }),
    );

    const acceptRes = makeRes();
    await acceptDriverJob({ params: { id: bookingId }, user: { id: driverId } }, acceptRes);
    expect(acceptRes.statusCode).toBe(200);
    expect(acceptRes.body.result.status).toBe("pickup_assigned");

    const bookingDoc = makeDoc({
      _id: bookingId,
      driver: driverId,
      status: "pickup_started",
      pickupOtp: "9999",
      dropOtp: "1111",
      paymentMode: "COD",
      totalAmount: 350,
      codAmount: 350,
      codCollected: false,
      statusHistory: [],
    });

    // Wrong OTP blocked
    mockBookingFindOne.mockResolvedValueOnce(bookingDoc);
    const badOtpRes = makeRes();
    await updateDriverJobStatus(
      {
        params: { id: bookingId },
        user: { id: driverId },
        body: { status: "picked_up", otp: "0000" },
      },
      badOtpRes,
    );
    expect(badOtpRes.statusCode).toBe(400);
    expect(badOtpRes.body.message).toMatch(/Invalid pickup OTP/i);

    // Valid OTP & weight updates to picked_up
    mockBookingFindOne.mockResolvedValueOnce(bookingDoc);
    const pickedRes = makeRes();
    await updateDriverJobStatus(
      {
        params: { id: bookingId },
        user: { id: driverId },
        body: { status: "picked_up", otp: "9999", pickupWeightKg: 4.5 },
      },
      pickedRes,
    );
    expect(pickedRes.statusCode).toBe(200);
    expect(bookingDoc.status).toBe("picked_up");
    expect(bookingDoc.pickupWeightKg).toBe(4.5);

    // Invalid jump picked_up -> delivered blocked
    mockBookingFindOne.mockResolvedValueOnce(bookingDoc);
    const badJumpRes = makeRes();
    await updateDriverJobStatus(
      {
        params: { id: bookingId },
        user: { id: driverId },
        body: { status: "delivered" },
      },
      badJumpRes,
    );
    expect(badJumpRes.statusCode).toBe(400);

    // Delivered from out_for_delivery marks codCollected = true
    bookingDoc.status = "out_for_delivery";
    mockBookingFindOne.mockResolvedValueOnce(bookingDoc);
    const deliveredRes = makeRes();
    await updateDriverJobStatus(
      {
        params: { id: bookingId },
        user: { id: driverId },
        body: { status: "delivered", otp: "1111", codCollected: true },
      },
      deliveredRes,
    );
    expect(deliveredRes.statusCode).toBe(200);
    expect(bookingDoc.status).toBe("delivered");
    expect(bookingDoc.codCollected).toBe(true);

    // History & earnings aggregation
    mockBookingFind.mockReturnValueOnce(
      makeChain([
        {
          _id: bookingId,
          bookingNumber: "LND-100001",
          deliveredAt: new Date(),
          driverTripFee: 50,
          driverEarning: 50,
          payoutSettled: false,
          paymentMode: "COD",
          codCollected: true,
          codDeposited: false,
          codAmount: 350,
          onTime: true,
        },
      ]),
    );
    mockBookingCountDocuments.mockResolvedValueOnce(2);

    const historyRes = makeRes();
    await getDriverHistoryAndEarnings({ user: { id: driverId } }, historyRes);
    expect(historyRes.statusCode).toBe(200);
    expect(historyRes.body.result).toMatchObject({
      weeklyEarnings: 50,
      weeklyTripFees: 50,
      weeklyTripCount: 1,
      waitingToBePaid: 50,
      jobsDone: 1,
      onTimePercent: 100,
      declinedCount: 2,
      codCashToDeposit: 350,
      codOrdersCount: 1,
    });
  });
});
