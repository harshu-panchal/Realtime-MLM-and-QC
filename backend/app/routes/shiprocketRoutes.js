import express from "express";
import {
  handleShiprocketTrackingWebhook,
  createShiprocketOrder,
  updateShiprocketOrder,
  updateShiprocketAddress,
  cancelShiprocket,
  assignShiprocketAwbForOrder,
  createShiprocketReturnOrder,
  createShiprocketExchangeOrder,
  updateShiprocketReturnOrder,
  getShiprocketOrder,
  listShiprocketOrdersHandler,
  listShiprocketReturnsHandler,
  exportShiprocketOrdersHandler,
  logoutShiprocket,
} from "../controller/shiprocketOrderController.js";
import { verifyToken, allowRoles } from "../middleware/authMiddleware.js";

const router = express.Router();

/**
 * Shiprocket tracking webhook — registered as the callback URL in
 * Shiprocket's panel. See shiprocketOrderController.js for the shared-secret
 * check (Shiprocket doesn't sign payloads, unlike Razorpay).
 */
router.post("/webhook/tracking", express.json(), handleShiprocketTrackingWebhook);

/**
 * Shiprocket operations for e-commerce orders. `:id` is our order id (or
 * Mongo _id); the payload is built from the order saved in the DB.
 * Shiprocket credentials stay on the server (SHIPROCKET_* in .env).
 */
const admin = [verifyToken, allowRoles("admin")];

// Account-level
router.post("/auth/logout", ...admin, logoutShiprocket);
router.get("/orders", ...admin, listShiprocketOrdersHandler);
router.post("/orders/export", ...admin, exportShiprocketOrdersHandler);
router.get("/returns", ...admin, listShiprocketReturnsHandler);

// Per order
router.get("/orders/:id", ...admin, getShiprocketOrder);
router.post("/orders/:id/create", ...admin, createShiprocketOrder);
router.post("/orders/:id/update", ...admin, updateShiprocketOrder);
router.post("/orders/:id/cancel", ...admin, cancelShiprocket);
router.post("/orders/:id/awb", ...admin, assignShiprocketAwbForOrder);
router.post("/orders/:id/return", ...admin, createShiprocketReturnOrder);
router.post("/orders/:id/return/update", ...admin, updateShiprocketReturnOrder);
router.post("/orders/:id/exchange", ...admin, createShiprocketExchangeOrder);

// Customer (own order) or admin can change the delivery address before dispatch.
router.post(
  "/orders/:id/address",
  verifyToken,
  allowRoles("customer", "user", "admin"),
  updateShiprocketAddress,
);

export default router;
