import express from "express";
import {
    signupSeller,
    loginSeller,
    sendSellerSignupOtp,
    verifySellerSignupOtp,
    sendSellerResetOtp,
    verifySellerResetOtp,
    resetSellerPassword,
    checkSellerExists,
    requestBusinessTypeChange,
    createSellerOnboardingOrder,
    verifySellerOnboardingPayment,
} from "../controller/sellerAuthController.js";
import { getSellerProfile, updateSellerProfile, requestWithdrawal, getNearbySellers, getSellerStorefront, getSellerDeliveryBoys, addSellerDeliveryBoy, removeSellerDeliveryBoy, getSellerSubscriptionStatus, createSellerSubscriptionOrder, verifySellerSubscriptionPayment, getSellerCommissionSummaryController, createSellerWalletRechargeOrder, verifySellerWalletRecharge, paySellerSubscriptionFromWalletController, getSellerPaymentDetails, updateSellerPaymentDetails, getSellerPaymentDetailsForCustomer } from "../controller/sellerController.js";
import { getSellerStats, getSellerEarnings } from "../controller/sellerStatsController.js";
import { getSellerWalletSummaryController } from "../controller/adminFinanceController.js";
import { verifyToken, allowRoles } from "../middleware/authMiddleware.js";
import {
    submitWalletDeposit,
    getMyWalletDeposits,
    getMyWalletDepositReceipt,
    depositReceiptUpload,
} from "../controller/walletDepositController.js";
import {
    authRouteRateLimiter,
    createContentLengthGuard,
    otpRouteRateLimiter,
} from "../middleware/securityMiddlewares.js";
import multer from "multer";

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });
const sellerOtpPayloadGuard = createContentLengthGuard(
    parseInt(process.env.AUTH_MAX_PAYLOAD_BYTES || "16384", 10),
    "Verification payload too large",
);

router.post(
    "/verification/send-otp",
    authRouteRateLimiter,
    otpRouteRateLimiter,
    sellerOtpPayloadGuard,
    sendSellerSignupOtp
);
router.post(
    "/verification/verify-otp",
    authRouteRateLimiter,
    otpRouteRateLimiter,
    sellerOtpPayloadGuard,
    verifySellerSignupOtp
);

router.post(
    "/signup",
    upload.any(),
    signupSeller
);
router.post("/onboarding/create-order", createSellerOnboardingOrder);
router.post("/onboarding/verify-payment", verifySellerOnboardingPayment);
router.post("/check-exists", checkSellerExists);
router.post("/login", loginSeller);
router.get("/nearby", getNearbySellers);
router.get("/:sellerId/storefront-meta", getSellerStorefront);
// Seller payment details (customer pays the seller directly: QR / UPI / bank)
router.get("/payment-details", verifyToken, allowRoles("seller"), getSellerPaymentDetails);
router.put("/payment-details", verifyToken, allowRoles("seller"), upload.single("qrImage"), updateSellerPaymentDetails);
router.get("/:sellerId/payment-details", verifyToken, getSellerPaymentDetailsForCustomer);

import { registerPushToken } from "../modules/notifications/notification.controller.js";

// Profile routes
router.post("/fcm-token", verifyToken, allowRoles("seller"), registerPushToken);
router.get(
    "/profile",
    verifyToken,
    allowRoles("seller"),
    getSellerProfile
);

router.put(
    "/profile",
    verifyToken,
    allowRoles("seller"),
    updateSellerProfile
);

// Own delivery boys (Free Delivery sellers)
router.get("/delivery-boys", verifyToken, allowRoles("seller"), getSellerDeliveryBoys);
router.post("/delivery-boys", verifyToken, allowRoles("seller"), addSellerDeliveryBoy);
router.delete("/delivery-boys/:id", verifyToken, allowRoles("seller"), removeSellerDeliveryBoy);

// Seller paid subscription (required to request withdrawals)
router.get("/subscription/status", verifyToken, allowRoles("seller"), getSellerSubscriptionStatus);
router.post("/subscription/create-order", verifyToken, allowRoles("seller"), createSellerSubscriptionOrder);
router.post("/subscription/verify-payment", verifyToken, allowRoles("seller"), verifySellerSubscriptionPayment);
router.post("/subscription/pay-from-wallet", verifyToken, allowRoles("seller"), paySellerSubscriptionFromWalletController);

// Analytics & Financials
router.get("/stats", verifyToken, allowRoles("seller"), getSellerStats);
router.get("/earnings", verifyToken, allowRoles("seller"), getSellerEarnings);
router.get("/wallet/summary", verifyToken, allowRoles("seller"), getSellerWalletSummaryController);
router.post("/request-withdrawal", verifyToken, allowRoles("seller"), requestWithdrawal);

// Seller commission wallet (no approval gate: a wallet-suspended seller must be able to recharge)
router.get("/commission/summary", verifyToken, allowRoles("seller"), getSellerCommissionSummaryController);
router.post("/wallet/recharge/create-order", verifyToken, allowRoles("seller"), createSellerWalletRechargeOrder);
router.post("/wallet/recharge/verify", verifyToken, allowRoles("seller"), verifySellerWalletRecharge);
// Add money to wallet by bank transfer (receipt + UTR, credited after admin verification)
router.get("/wallet/deposits", verifyToken, allowRoles("seller"), getMyWalletDeposits);
router.post("/wallet/deposits", verifyToken, allowRoles("seller"), depositReceiptUpload, submitWalletDeposit);
router.get("/wallet/deposits/:id/receipt", verifyToken, allowRoles("seller"), getMyWalletDepositReceipt);
router.post("/business-type-request", verifyToken, allowRoles("seller"), requestBusinessTypeChange);

export default router;
