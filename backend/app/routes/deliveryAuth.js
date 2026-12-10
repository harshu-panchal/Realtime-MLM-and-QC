import express from "express";
import {
  signupDelivery,
  loginDelivery,
  verifyDeliveryOTP,
  getDeliveryProfile,
  updateDeliveryProfile,
  deleteDeliveryAccount,
  createDeliveryOnboardingOrder,
  verifyDeliveryOnboardingPayment,
} from "../controller/deliveryAuthController.js";
import {
  getDeliveryStats,
  getDeliveryEarnings,
  getDeliveryCodCashSummary,
  submitDeliveryCodCashToAdmin,
  getMyDeliveryOrders,
  requestWithdrawal,
  updateDeliveryLocation,
} from "../controller/deliveryController.js";
import {
  triggerSOS,
  updateEmergencyContacts,
} from "../controller/sosController.js";
import { getRiderWalletSummaryController } from "../controller/adminFinanceController.js";

import { verifyToken, allowRoles } from "../middleware/authMiddleware.js";
import {
    submitWalletDeposit,
    getMyWalletDeposits,
    getMyWalletDepositReceipt,
    depositReceiptUpload,
} from "../controller/walletDepositController.js";
import multer from "multer";

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

// Onboarding Fee Payment Routes
router.post("/onboarding/create-order", createDeliveryOnboardingOrder);
router.post("/onboarding/verify-payment", verifyDeliveryOnboardingPayment);

router.post(
  "/send-signup-otp",
  upload.any(),
  signupDelivery,
);
router.post("/send-login-otp", loginDelivery);
router.post("/verify-otp", verifyDeliveryOTP);

import { registerPushToken } from "../modules/notifications/notification.controller.js";

// Profile routes
router.post("/fcm-token", verifyToken, allowRoles("delivery"), registerPushToken);
router.get("/profile", verifyToken, getDeliveryProfile);
router.put("/profile", verifyToken, updateDeliveryProfile);
router.delete("/delete-account", verifyToken, deleteDeliveryAccount);
router.get("/stats", verifyToken, getDeliveryStats);
router.get("/earnings", verifyToken, getDeliveryEarnings);
router.get("/cod/summary", verifyToken, allowRoles("delivery"), getDeliveryCodCashSummary);
router.post("/cod/pay", verifyToken, allowRoles("delivery"), submitDeliveryCodCashToAdmin);
router.get("/wallet/summary", verifyToken, allowRoles("delivery"), getRiderWalletSummaryController);
// Add money to wallet by bank transfer (receipt + UTR, credited after admin verification)
router.get("/wallet/deposits", verifyToken, allowRoles("delivery"), getMyWalletDeposits);
router.post("/wallet/deposits", verifyToken, allowRoles("delivery"), depositReceiptUpload, submitWalletDeposit);
router.get("/wallet/deposits/:id/receipt", verifyToken, allowRoles("delivery"), getMyWalletDepositReceipt);
router.get(
  "/order-history",
  verifyToken,
  allowRoles("delivery"),
  getMyDeliveryOrders,
);
router.post("/request-withdrawal", verifyToken, requestWithdrawal);
router.post("/location", verifyToken, updateDeliveryLocation);

// SOS & Emergency Contacts
router.post("/sos/trigger", verifyToken, allowRoles("delivery"), triggerSOS);
router.put("/emergency-contacts", verifyToken, allowRoles("delivery"), updateEmergencyContacts);

// NOTE: Delivery-completion OTP generation/validation lives on the
// canonical workflow routes:
//   POST /orders/workflow/:orderId/otp/request
//   POST /orders/workflow/:orderId/otp/verify
// The previous /delivery/orders/:orderId/(generate|validate)-otp
// endpoints were removed once the workflow state machine became the
// single source of truth (see backend/app/services/orderWorkflowService.js
// requestHandoffOtpAtomic / verifyHandoffOtpAndDeliver).

export default router;
