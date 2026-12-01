import express from "express";
import multer from "multer";
import { verifyToken, allowRoles, requireVerifiedDriver } from "../middleware/authMiddleware.js";
import {
  sendDriverSignupOtp,
  sendDriverLoginOtp,
  verifyDriverOtp,
  getDriverProfile,
  updateDriverProfile,
  submitDriverVerification,
  deleteDriverAccount,
} from "../controller/driverAuthController.js";
import {
  getDriverJobs,
  acceptDriverJob,
  declineDriverJob,
  updateDriverJobStatus,
  getDriverHistoryAndEarnings,
  updateDriverLocation,
} from "../controller/driverJobController.js";
import { registerPushToken } from "../modules/notifications/notification.controller.js";

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

// Auth routes
router.post("/send-signup-otp", upload.any(), sendDriverSignupOtp);
router.post("/send-login-otp", sendDriverLoginOtp);
router.post("/verify-otp", verifyDriverOtp);

// Authenticated Driver routes
router.post("/fcm-token", verifyToken, allowRoles("driver"), registerPushToken);
router.get("/profile", verifyToken, allowRoles("driver"), getDriverProfile);
router.put("/profile", verifyToken, allowRoles("driver"), updateDriverProfile);
router.post(
  "/verification",
  verifyToken,
  allowRoles("driver"),
  upload.any(),
  submitDriverVerification,
);
router.delete("/delete-account", verifyToken, allowRoles("driver"), deleteDriverAccount);
router.post("/location", verifyToken, allowRoles("driver"), updateDriverLocation);

// Jobs & Earnings routes
router.get("/jobs", verifyToken, allowRoles("driver"), getDriverJobs);
router.get("/history", verifyToken, allowRoles("driver"), getDriverHistoryAndEarnings);
router.post("/jobs/:id/accept", verifyToken, allowRoles("driver"), requireVerifiedDriver, acceptDriverJob);
router.post("/jobs/:id/decline", verifyToken, allowRoles("driver"), requireVerifiedDriver, declineDriverJob);
router.patch("/jobs/:id/status", verifyToken, allowRoles("driver"), requireVerifiedDriver, updateDriverJobStatus);

export default router;
