import handleResponse from "../utils/helper.js";
import {
  processTrackingWebhook,
  confirmDeliveryByCustomer,
  forceMarkDelivered,
  createShiprocketOrderFromDb,
  updateShiprocketOrderFromDb,
  updateShiprocketDeliveryAddress,
  cancelShiprocketOrder,
  assignShiprocketAwb,
  createShiprocketReturn,
  createShiprocketExchange,
  updateShiprocketReturn,
  getShiprocketOrderDetails,
  listShiprocketOrders,
  listShiprocketReturns,
  exportShiprocketOrders,
  logoutShiprocketToken,
} from "../services/shiprocketWorkflowService.js";
import { requireCanonicalOrderId } from "../utils/orderLookup.js";
import logger from "../services/logger.js";

/**
 * Shiprocket tracking webhook. Shared-secret auth via a custom header
 * (Shiprocket lets you configure an arbitrary token/secret when registering
 * a webhook URL in their panel) rather than HMAC — Shiprocket does not sign
 * webhook bodies the way Razorpay does.
 */
export const handleShiprocketTrackingWebhook = async (req, res) => {
  try {
    const expectedSecret = process.env.SHIPROCKET_WEBHOOK_SECRET;
    const providedSecret = req.headers["x-shiprocket-webhook-token"];

    if (expectedSecret && providedSecret !== expectedSecret) {
      logger.warn("[shiprocketOrderController] Webhook rejected: bad/missing token");
      return res.status(401).send("Unauthorized");
    }

    await processTrackingWebhook(req.body || {});
    return res.status(200).send("OK");
  } catch (error) {
    if (error.statusCode === 404) {
      // Unknown AWB/order — acknowledge so Shiprocket doesn't keep retrying
      // a webhook we can never resolve, but log for investigation.
      logger.warn(`[shiprocketOrderController] ${error.message}`);
      return res.status(200).send("OK");
    }
    logger.error(`[shiprocketOrderController] Webhook processing failed: ${error.message}`);
    return res.status(500).send("Internal Server Error");
  }
};

export const confirmOrderReceived = async (req, res) => {
  try {
    const orderId = await requireCanonicalOrderId(req.params.id);
    const order = await confirmDeliveryByCustomer({
      orderId,
      customerId: req.user.id,
    });
    return handleResponse(res, 200, "Delivery confirmed", order);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

// Shared wrapper for the Shiprocket admin/customer endpoints below.
const shiprocketAction = (message, run) => async (req, res) => {
  try {
    const result = await run(req);
    return handleResponse(res, 200, message, result);
  } catch (error) {
    if (!error.statusCode || error.statusCode >= 500) {
      logger.error(`[shiprocketOrderController] ${message} failed: ${error.message}`);
    }
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};

const isAdmin = (req) => String(req.user?.role || "").toLowerCase() === "admin";

export const createShiprocketOrder = shiprocketAction("Order created on Shiprocket", (req) =>
  createShiprocketOrderFromDb(req.params.id),
);

export const updateShiprocketOrder = shiprocketAction("Order updated on Shiprocket", (req) =>
  updateShiprocketOrderFromDb(req.params.id),
);

// Customers may change only their own order's address; admin any order.
export const updateShiprocketAddress = shiprocketAction("Delivery address updated", (req) =>
  updateShiprocketDeliveryAddress(req.params.id, req.body || {}, {
    customerId: isAdmin(req) ? undefined : req.user.id,
  }),
);

export const cancelShiprocket = shiprocketAction("Order cancelled on Shiprocket", (req) =>
  cancelShiprocketOrder(req.params.id),
);

export const assignShiprocketAwbForOrder = shiprocketAction("AWB assigned", (req) =>
  assignShiprocketAwb(req.params.id, {
    courierId: req.body?.courierId,
    type: req.body?.type,
  }),
);

export const createShiprocketReturnOrder = shiprocketAction("Return order created", (req) =>
  createShiprocketReturn(req.params.id),
);

export const createShiprocketExchangeOrder = shiprocketAction("Exchange order created", (req) =>
  createShiprocketExchange(req.params.id, { returnReason: req.body?.returnReason }),
);

export const updateShiprocketReturnOrder = shiprocketAction("Return order updated", (req) =>
  updateShiprocketReturn(req.params.id, req.body || {}),
);

export const getShiprocketOrder = shiprocketAction("Shiprocket order details", (req) =>
  getShiprocketOrderDetails(req.params.id),
);

export const listShiprocketOrdersHandler = shiprocketAction("Shiprocket orders", (req) =>
  listShiprocketOrders(req.query || {}),
);

export const listShiprocketReturnsHandler = shiprocketAction("Shiprocket return orders", (req) =>
  listShiprocketReturns(req.query || {}),
);

export const exportShiprocketOrdersHandler = shiprocketAction(
  "Export started, Shiprocket will email the CSV link",
  (req) =>
    exportShiprocketOrders({
      from: req.body?.from,
      to: req.body?.to,
      dateType: req.body?.dateType,
    }),
);

export const logoutShiprocket = shiprocketAction("Shiprocket token logged out", () =>
  logoutShiprocketToken(),
);

export const forceOrderDelivered = async (req, res) => {
  try {
    const orderId = await requireCanonicalOrderId(req.params.id);
    const order = await forceMarkDelivered({
      orderId,
      adminId: req.user.id,
    });
    return handleResponse(res, 200, "Order marked as delivered", order);
  } catch (error) {
    return handleResponse(res, error.statusCode || 500, error.message);
  }
};
