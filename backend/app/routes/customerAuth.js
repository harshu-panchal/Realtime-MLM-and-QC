import express from "express";
import {
    signupCustomer,
    loginCustomer,
    verifyCustomerOTP,
    getCustomerProfile,
    updateCustomerProfile,
    getCustomerTransactions,
    deleteCustomerAccount,
    createCustomerSubscriptionOrder,
    verifyCustomerSubscriptionPayment,
    getCustomerSubscriptionStatus,
    payCustomerSubscriptionFromWallet,
    requestCustomerWithdrawal,
    getCustomerWithdrawals,
    getWalletTransferSummary,
    findWalletTransferRecipient,
    transferWalletToWallet,
    getCustomerUpgradeIncome,
} from "../controller/customerAuthController.js";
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

import { registerPushToken } from "../modules/notifications/notification.controller.js";

const router = express.Router();
const smallAuthPayload = createContentLengthGuard(
    parseInt(process.env.AUTH_MAX_PAYLOAD_BYTES || "16384", 10),
    "Auth payload too large",
);
router.post("/send-signup-otp", authRouteRateLimiter, otpRouteRateLimiter, smallAuthPayload, signupCustomer);
router.post("/send-login-otp", authRouteRateLimiter, otpRouteRateLimiter, smallAuthPayload, loginCustomer);
router.post("/verify-otp", authRouteRateLimiter, otpRouteRateLimiter, smallAuthPayload, verifyCustomerOTP);

// Weekly Subscription routes (Razorpay)
router.post("/subscription/create-order", createCustomerSubscriptionOrder);
router.post("/subscription/verify-payment", verifyCustomerSubscriptionPayment);
router.get("/subscription/status", verifyToken, getCustomerSubscriptionStatus);
router.post("/subscription/pay-from-wallet", verifyToken, payCustomerSubscriptionFromWallet);
// Customer withdrawal (Bank Transfer / Wallet to Wallet / Quick Transfer)
router.post("/request-withdrawal", verifyToken, requestCustomerWithdrawal);
router.get("/withdrawals", verifyToken, getCustomerWithdrawals);
// Wallet to Wallet transfer (MLM income, no deduction)
router.get("/wallet-transfer/summary", verifyToken, getWalletTransferSummary);
router.get("/wallet-transfer/recipient", verifyToken, findWalletTransferRecipient);
router.post("/wallet-transfer", verifyToken, transferWalletToWallet);
// Upgrade Income (not a wallet): user's real-time MLM pool income
router.get("/wallet/upgrade-income", verifyToken, getCustomerUpgradeIncome);
// Add money to wallet by bank transfer (receipt + UTR, credited after admin verification)
router.get("/wallet/deposits", verifyToken, allowRoles("customer", "user"), getMyWalletDeposits);
router.post("/wallet/deposits", verifyToken, allowRoles("customer", "user"), depositReceiptUpload, submitWalletDeposit);
router.get("/wallet/deposits/:id/receipt", verifyToken, allowRoles("customer", "user"), getMyWalletDepositReceipt);

// FCM push token registration
router.post("/fcm-token", verifyToken, registerPushToken);

// Profile routes
router.get("/profile", verifyToken, getCustomerProfile);
router.put("/profile", verifyToken, updateCustomerProfile);
router.delete("/delete-account", verifyToken, deleteCustomerAccount);

// Wallet
router.get("/transactions", verifyToken, getCustomerTransactions);

export default router;
