import express from "express";
import {
    bootstrapAdmin,
    signupAdmin,
    loginAdmin,
} from "../controller/adminAuthController.js";
import {
    getAdminProfile,
    updateAdminProfile,
    updateAdminPassword,
    getAdminStats,
    getDeliveryPartners,
    approveDeliveryPartner,
    rejectDeliveryPartner,
    getActiveFleet,
    getSellerDeliveryBoysAdmin,
    getAdminWalletData,
    getDeliveryTransactions,
    settleTransaction,
    bulkSettleDelivery,
    getActiveSellers,
    getPendingSellers,
    approveSellerApplication,
    rejectSellerApplication,
    suspendSeller,
    revokeSellerSuspension,
    getSellerCommissionReport,
    deleteSeller,
    updateSellerCommission,
    getSellerWithdrawals,
    getDeliveryWithdrawals,
    getCustomerWithdrawals,
    updateWithdrawalStatus,
    getSellerTransactions,
    getDeliveryCashBalances,
    getRiderCashDetails,
    settleRiderCash,
    getCashSettlementHistory,
    getUsers,
    getUserById,
    getSellers,
    getSellerLocations,
    getBusinessTypeChangeRequests,
    approveBusinessTypeChangeRequest,
    rejectBusinessTypeChangeRequest,
} from "../controller/adminController.js";
import {
    exportAdminFinanceStatementController,
    getAdminFinanceLedgerController,
    getAdminFinancePayoutsController,
    getAdminFinanceSummaryController,
    getDeliverySettingsController,
    processAdminFinancePayoutsController,
    updateDeliverySettingsController,
} from "../controller/adminFinanceController.js";
import {
    getSOSAlerts,
    acknowledgeSOSAlert,
    resolveSOSAlert,
} from "../controller/sosController.js";
import {
    getAdminDrivers,
    getAdminDriverDetail,
    approveAdminDriver,
    rejectAdminDriver,
    suspendAdminDriver,
    reactivateAdminDriver,
    deleteAdminDriver,
    getAdminLaundryBookings,
    createAdminLaundryBooking,
    assignAdminLaundryBooking,
    updateAdminLaundryBookingStatus,
    settleAdminLaundryBooking,
} from "../controller/admin/driverController.js";

import { verifyToken, allowRoles } from "../middleware/authMiddleware.js";
import {
    adminBootstrapRateLimiter,
    authRouteRateLimiter,
    createContentLengthGuard,
} from "../middleware/securityMiddlewares.js";

const router = express.Router();

const smallAdminPayload = createContentLengthGuard(
    parseInt(process.env.ADMIN_AUTH_MAX_PAYLOAD_BYTES || "20480", 10),
    "Admin auth payload too large",
);
router.post("/bootstrap", adminBootstrapRateLimiter, smallAdminPayload, bootstrapAdmin);
router.post("/signup", adminBootstrapRateLimiter, smallAdminPayload, signupAdmin);
router.post("/login", authRouteRateLimiter, smallAdminPayload, loginAdmin);

// Profile routes
router.get(
    "/profile",
    verifyToken,
    allowRoles("admin"),
    getAdminProfile
);

router.put(
    "/profile",
    verifyToken,
    allowRoles("admin"),
    updateAdminProfile
);

router.put(
    "/profile/password",
    verifyToken,
    allowRoles("admin"),
    updateAdminPassword
);

router.get(
    "/stats",
    verifyToken,
    allowRoles("admin"),
    getAdminStats
);
router.get(
    "/finance/summary",
    verifyToken,
    allowRoles("admin"),
    getAdminFinanceSummaryController,
);
router.get(
    "/finance/ledger",
    verifyToken,
    allowRoles("admin"),
    getAdminFinanceLedgerController,
);
router.get(
    "/finance/payouts",
    verifyToken,
    allowRoles("admin"),
    getAdminFinancePayoutsController,
);
router.post(
    "/finance/payouts/process",
    verifyToken,
    allowRoles("admin"),
    processAdminFinancePayoutsController,
);
router.get(
    "/finance/export-statement",
    verifyToken,
    allowRoles("admin"),
    exportAdminFinanceStatementController,
);
router.get(
    "/settings/delivery",
    verifyToken,
    allowRoles("admin"),
    getDeliverySettingsController,
);
router.put(
    "/settings/delivery",
    verifyToken,
    allowRoles("admin"),
    updateDeliverySettingsController,
);
router.get("/users", verifyToken, allowRoles("admin"), getUsers);
router.get("/users/:id", verifyToken, allowRoles("admin"), getUserById);
router.get("/sellers", verifyToken, allowRoles("admin"), getSellers);
router.get("/sellers/locations", verifyToken, allowRoles("admin"), getSellerLocations);
router.get("/sellers/active", verifyToken, allowRoles("admin"), getActiveSellers);
router.get(
    "/sellers/pending",
    verifyToken,
    allowRoles("admin"),
    getPendingSellers
);
router.patch(
    "/sellers/approve/:id",
    verifyToken,
    allowRoles("admin"),
    approveSellerApplication
);
router.delete(
    "/sellers/reject/:id",
    verifyToken,
    allowRoles("admin"),
    rejectSellerApplication
);
router.patch(
    "/sellers/:id/suspend",
    verifyToken,
    allowRoles("admin"),
    suspendSeller
);
// Seller commission report (read-only)
router.get(
    "/seller-commissions",
    verifyToken,
    allowRoles("admin"),
    getSellerCommissionReport
);
// Revoke a suspension (restores previous status: approved / pending)
router.patch(
    "/sellers/:id/revoke-suspension",
    verifyToken,
    allowRoles("admin"),
    revokeSellerSuspension
);
router.delete(
    "/sellers/:id",
    verifyToken,
    allowRoles("admin"),
    deleteSeller
);
router.patch(
    "/sellers/:id/commission",
    verifyToken,
    allowRoles("admin"),
    updateSellerCommission
);

router.get(
    "/sellers/business-type-requests",
    verifyToken,
    allowRoles("admin"),
    getBusinessTypeChangeRequests
);
router.post(
    "/sellers/:sellerId/business-type-request/approve",
    verifyToken,
    allowRoles("admin"),
    approveBusinessTypeChangeRequest
);
router.post(
    "/sellers/:sellerId/business-type-request/reject",
    verifyToken,
    allowRoles("admin"),
    rejectBusinessTypeChangeRequest
);

router.get(
    "/delivery-partners",
    verifyToken,
    allowRoles("admin"),
    getDeliveryPartners
);

router.patch(
    "/delivery-partners/approve/:id",
    verifyToken,
    allowRoles("admin"),
    approveDeliveryPartner
);

router.delete(
    "/delivery-partners/reject/:id",
    verifyToken,
    allowRoles("admin"),
    rejectDeliveryPartner
);

router.get("/active-fleet", verifyToken, allowRoles("admin"), getActiveFleet);
// Delivery boys added by sellers (read-only, with seller details)
router.get("/seller-delivery-boys", verifyToken, allowRoles("admin"), getSellerDeliveryBoysAdmin);

// =======================
// LAUNDRY DRIVERS & VERIFICATION
// =======================
router.get("/drivers", verifyToken, allowRoles("admin"), getAdminDrivers);
router.get("/drivers/:id", verifyToken, allowRoles("admin"), getAdminDriverDetail);
router.patch("/drivers/:id/approve", verifyToken, allowRoles("admin"), approveAdminDriver);
router.patch("/drivers/:id/reject", verifyToken, allowRoles("admin"), rejectAdminDriver);
router.patch("/drivers/:id/suspend", verifyToken, allowRoles("admin"), suspendAdminDriver);
router.patch("/drivers/:id/reactivate", verifyToken, allowRoles("admin"), reactivateAdminDriver);
router.delete("/drivers/:id", verifyToken, allowRoles("admin"), deleteAdminDriver);

// =======================
// LAUNDRY PICKUP & DROP BOOKINGS
// =======================
router.get("/laundry-bookings", verifyToken, allowRoles("admin"), getAdminLaundryBookings);
router.post("/laundry-bookings", verifyToken, allowRoles("admin"), createAdminLaundryBooking);
router.patch("/laundry-bookings/:id/assign", verifyToken, allowRoles("admin"), assignAdminLaundryBooking);
router.patch("/laundry-bookings/:id/status", verifyToken, allowRoles("admin"), updateAdminLaundryBookingStatus);
router.patch("/laundry-bookings/:id/settle", verifyToken, allowRoles("admin"), settleAdminLaundryBooking);
router.get("/wallet-data", verifyToken, allowRoles("admin"), getAdminWalletData);

// Delivery Payouts / Funds
router.get("/delivery-transactions", verifyToken, allowRoles('admin'), getDeliveryTransactions);
router.put("/transactions/:id/settle", verifyToken, allowRoles("admin"), settleTransaction);
router.put("/transactions/bulk-settle-delivery", verifyToken, allowRoles("admin"), bulkSettleDelivery);

// Cash Collection Hub
router.get("/delivery-cash", verifyToken, allowRoles("admin"), getDeliveryCashBalances);
router.get("/rider-cash-details/:id", verifyToken, allowRoles("admin"), getRiderCashDetails);
router.post("/settle-cash", verifyToken, allowRoles("admin"), settleRiderCash);
router.get("/cash-history", verifyToken, allowRoles("admin"), getCashSettlementHistory);

// Seller Withdrawal Management
router.get("/seller-withdrawals", verifyToken, allowRoles("admin"), getSellerWithdrawals);
router.get("/delivery-withdrawals", verifyToken, allowRoles("admin"), getDeliveryWithdrawals);
router.get("/customer-withdrawals", verifyToken, allowRoles("admin"), getCustomerWithdrawals);
router.get("/seller-transactions", verifyToken, allowRoles("admin"), getSellerTransactions);
router.put("/withdrawals/:id", verifyToken, allowRoles("admin"), updateWithdrawalStatus);

// =======================
// SOS ALERTS
// =======================
router.get("/sos-alerts", verifyToken, allowRoles("admin"), getSOSAlerts);
router.put("/sos-alerts/:id/acknowledge", verifyToken, allowRoles("admin"), acknowledgeSOSAlert);
router.put("/sos-alerts/:id/resolve", verifyToken, allowRoles("admin"), resolveSOSAlert);

// Protected admin route example
router.get(
    "/dashboard",
    verifyToken,
    allowRoles("admin"),
    (req, res) => {
        res.json({
            success: true,
            message: "Welcome to Admin Dashboard",
        });
    }
);

export default router;


// Disabled/placeholder routes removed
