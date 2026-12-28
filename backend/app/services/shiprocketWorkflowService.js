import Order from "../models/order.js";
import { WORKFLOW_STATUS, legacyStatusFromWorkflow } from "../constants/orderWorkflow.js";
import { pushOrder, assignAwb, generatePickup } from "./shiprocketService.js";
import * as shiprocketApi from "./shiprocketService.js";
import { emitOrderStatusUpdate } from "./orderSocketEmitter.js";
import { requireCanonicalOrderId } from "../utils/orderLookup.js";
import logger from "./logger.js";

/**
 * Orchestrates the E-commerce (Shiprocket) order lifecycle. This is the
 * ecommerce-only counterpart to orderWorkflowService.js's hyperlocal
 * rider-broadcast machinery — the two never share transition functions.
 *
 * KNOWN LIMITATION: Order.address (captured at checkout for hyperlocal
 * delivery) has no dedicated pincode/state fields — only a free-text
 * `address` string. buildShiprocketOrderPayload() best-effort-extracts a
 * 6-digit pincode from that string and leaves billing_state blank when it
 * can't be inferred. Shiprocket's serviceability checks require both, so a
 * checkout-flow change to capture structured pincode/state for ecommerce
 * orders is a real follow-up — flagged here rather than silently assumed
 * correct.
 */

const DEFAULT_PACKAGE_DIMENSIONS_CM = { length: 10, breadth: 10, height: 10 };
const DEFAULT_PACKAGE_WEIGHT_KG = 0.5;

function extractPincode(addressText = "") {
  const match = String(addressText || "").match(/\b\d{6}\b/);
  return match ? match[0] : "";
}

function getPickupLocationNickname() {
  const nickname = process.env.SHIPROCKET_PICKUP_LOCATION;
  if (!nickname) {
    throw new Error("SHIPROCKET_PICKUP_LOCATION is not configured");
  }
  return nickname;
}

// Shiprocket wants a plain 10-digit Indian mobile number.
function normalizePhone(phone = "") {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * Fills billing_city / billing_state from the pincode via Shiprocket's
 * postcode lookup — Order.address has no state field, and Shiprocket
 * rejects orders without one. Best effort: on any failure the payload is
 * returned unchanged.
 */
export async function enrichPayloadFromPincode(payload, prefix = "billing") {
  const pincode = payload?.[`${prefix}_pincode`];
  if (!pincode) return payload;
  try {
    const result = await shiprocketApi.getPostcodeDetails(pincode);
    const details = result?.postcode_details || {};
    if (details.city) payload[`${prefix}_city`] = details.city;
    if (details.state) payload[`${prefix}_state`] = details.state;
  } catch (error) {
    logger.warn(`[shiprocketWorkflowService] Pincode lookup failed for ${pincode}: ${error.message}`);
  }
  return payload;
}

export function buildShiprocketOrderPayload(order) {
  const address = order.address || {};
  // Checkout stores the pincode inside `city` ("Pune 410501"), so look in both.
  const pincode = extractPincode(`${address.address || ""} ${address.city || ""}`);
  const subTotal = order.paymentBreakdown?.productSubtotal || order.pricing?.subtotal || 0;

  return {
    order_id: order.orderId,
    order_date: new Date(order.createdAt || Date.now()).toISOString().slice(0, 19).replace("T", " "),
    pickup_location: getPickupLocationNickname(),
    billing_customer_name: address.name || "Customer",
    billing_last_name: "",
    billing_address: address.address || "",
    billing_city: address.city || "",
    billing_pincode: pincode,
    billing_state: address.state || "",
    billing_country: "India",
    billing_email: order.customerEmail || "customer@example.com",
    billing_phone: normalizePhone(address.phone),
    shipping_is_billing: true,
    order_items: (order.items || []).map((item) => ({
      name: item.name || "Item",
      sku: String(item.product || item._id || "item"),
      units: item.quantity || 1,
      selling_price: item.price || 0,
    })),
    payment_method: order.paymentMode === "COD" ? "COD" : "Prepaid",
    sub_total: subTotal,
    length: DEFAULT_PACKAGE_DIMENSIONS_CM.length,
    breadth: DEFAULT_PACKAGE_DIMENSIONS_CM.breadth,
    height: DEFAULT_PACKAGE_DIMENSIONS_CM.height,
    weight: DEFAULT_PACKAGE_WEIGHT_KG,
  };
}

async function transitionTo(orderId, workflowStatus, extraSet = {}) {
  return Order.findOneAndUpdate(
    { orderId },
    {
      $set: {
        workflowStatus,
        status: legacyStatusFromWorkflow(workflowStatus),
        ...extraSet,
      },
    },
    { new: true },
  );
}

/**
 * Runs the full push -> AWB -> pickup sequence for an ecommerce order that
 * has just moved to SELLER_ACCEPTED. Each step persists as it completes so
 * a failure partway through leaves a clear, resumable trail on the order
 * rather than losing progress — this function does not currently retry
 * automatically; a stalled order is visible via shipment.trackingStatus
 * being unset past SHIPMENT_CREATED and can be retried manually (Phase 2
 * follow-up: an admin "retry shipment" action).
 */
export async function handleSellerAccept(order) {
  const orderId = order.orderId;

  try {
    const payload = await enrichPayloadFromPincode(buildShiprocketOrderPayload(order));
    const pushResult = await pushOrder(payload);

    const shipmentId = pushResult?.shipment_id;
    const shiprocketOrderId = pushResult?.order_id;

    const afterPush = await transitionTo(orderId, WORKFLOW_STATUS.SHIPMENT_CREATED, {
      "shipment.shiprocketOrderId": shiprocketOrderId,
      "shipment.shipmentId": shipmentId,
    });

    emitOrderStatusUpdate(
      orderId,
      { workflowStatus: WORKFLOW_STATUS.SHIPMENT_CREATED },
      afterPush?.customer,
    );

    const awbResult = await assignAwb({ shipmentId });
    const awbData = awbResult?.response?.data || awbResult || {};

    await Order.findOneAndUpdate(
      { orderId },
      {
        $set: {
          "shipment.awbCode": awbData.awb_code,
          "shipment.courierName": awbData.courier_name,
          "shipment.courierId": awbData.courier_company_id,
        },
      },
    );

    const pickupResult = await generatePickup({ shipmentId });

    const afterPickup = await transitionTo(orderId, WORKFLOW_STATUS.PICKUP_SCHEDULED, {
      "shipment.pickupScheduledAt": new Date(),
      "shipment.pickupTokenNumber": pickupResult?.pickup_token_number || "",
    });

    emitOrderStatusUpdate(
      orderId,
      { workflowStatus: WORKFLOW_STATUS.PICKUP_SCHEDULED },
      afterPickup?.customer,
    );

    return afterPickup;
  } catch (error) {
    logger.error(`[shiprocketWorkflowService] handleSellerAccept failed for ${orderId}: ${error.message}`);
    throw error;
  }
}

const TRACKING_STATUS_TO_WORKFLOW = {
  shipped: WORKFLOW_STATUS.SHIPPED,
  "in transit": WORKFLOW_STATUS.IN_TRANSIT,
  in_transit: WORKFLOW_STATUS.IN_TRANSIT,
  "out for delivery": WORKFLOW_STATUS.OUT_FOR_DELIVERY_COURIER,
  out_for_delivery: WORKFLOW_STATUS.OUT_FOR_DELIVERY_COURIER,
  // Never jump straight to DELIVERED — the customer (or an admin override)
  // must confirm receipt first. See confirm-received / force-delivered.
  delivered: WORKFLOW_STATUS.DELIVERED_PENDING_CONFIRMATION,
  rto: WORKFLOW_STATUS.RTO,
  "rto initiated": WORKFLOW_STATUS.RTO,
  "return to origin": WORKFLOW_STATUS.RTO,
  undelivered: WORKFLOW_STATUS.RTO,
};

function resolveWorkflowFromTrackingStatus(currentStatus) {
  const normalized = String(currentStatus || "").trim().toLowerCase();
  return TRACKING_STATUS_TO_WORKFLOW[normalized] || null;
}

/**
 * Applies an incoming Shiprocket tracking webhook payload to the matching
 * order. Looks the order up by AWB (most reliable webhook identifier),
 * falling back to Shiprocket's order_id. Appends to trackingHistory
 * regardless of whether the status maps to a workflow transition, so the
 * full raw history is always retrievable even for statuses we don't
 * explicitly model.
 */
export async function processTrackingWebhook(payload = {}) {
  const awbCode = payload.awb || payload.awb_code;
  const shiprocketOrderId = payload.order_id;

  const order = awbCode
    ? await Order.findOne({ "shipment.awbCode": awbCode })
    : await Order.findOne({ "shipment.shiprocketOrderId": shiprocketOrderId });

  if (!order) {
    const error = new Error("No matching order found for this tracking webhook");
    error.statusCode = 404;
    throw error;
  }

  const historyEntry = {
    status: payload.current_status || "",
    statusDate: payload.current_status_date ? new Date(payload.current_status_date) : new Date(),
    activity: payload.current_status || "",
    location: payload.location || "",
    raw: payload,
  };

  const nextWorkflowStatus = resolveWorkflowFromTrackingStatus(payload.current_status);
  const update = {
    $push: { "shipment.trackingHistory": historyEntry },
    $set: { "shipment.trackingStatus": payload.current_status || order.shipment?.trackingStatus },
  };
  if (nextWorkflowStatus) {
    update.$set.workflowStatus = nextWorkflowStatus;
    update.$set.status = legacyStatusFromWorkflow(nextWorkflowStatus);
  }

  const updated = await Order.findOneAndUpdate({ _id: order._id }, update, { new: true });

  if (nextWorkflowStatus) {
    emitOrderStatusUpdate(updated.orderId, { workflowStatus: nextWorkflowStatus }, updated.customer);
  }

  return updated;
}

/**
 * Customer confirms receipt — the only normal path from
 * DELIVERED_PENDING_CONFIRMATION to DELIVERED for ecommerce orders (no
 * proximity/OTP handoff is possible for a nationwide shipment).
 */
export async function confirmDeliveryByCustomer({ orderId, customerId }) {
  const order = await Order.findOneAndUpdate(
    {
      orderId,
      customer: customerId,
      workflowStatus: WORKFLOW_STATUS.DELIVERED_PENDING_CONFIRMATION,
    },
    {
      $set: {
        workflowStatus: WORKFLOW_STATUS.DELIVERED,
        status: legacyStatusFromWorkflow(WORKFLOW_STATUS.DELIVERED),
        "deliveryConfirmedByCustomer.confirmed": true,
        "deliveryConfirmedByCustomer.confirmedAt": new Date(),
        "deliveryConfirmedByCustomer.confirmedVia": "customer",
      },
    },
    { new: true },
  );

  if (!order) {
    const error = new Error("Order is not awaiting delivery confirmation");
    error.statusCode = 409;
    throw error;
  }

  emitOrderStatusUpdate(order.orderId, { workflowStatus: WORKFLOW_STATUS.DELIVERED }, order.customer);
  return order;
}

/**
 * Admin fallback for customers who never confirm receipt.
 */
export async function forceMarkDelivered({ orderId, adminId }) {
  const order = await Order.findOneAndUpdate(
    {
      orderId,
      workflowStatus: {
        $in: [
          WORKFLOW_STATUS.DELIVERED_PENDING_CONFIRMATION,
          WORKFLOW_STATUS.OUT_FOR_DELIVERY_COURIER,
          WORKFLOW_STATUS.IN_TRANSIT,
        ],
      },
    },
    {
      $set: {
        workflowStatus: WORKFLOW_STATUS.DELIVERED,
        status: legacyStatusFromWorkflow(WORKFLOW_STATUS.DELIVERED),
        "deliveryConfirmedByCustomer.confirmed": true,
        "deliveryConfirmedByCustomer.confirmedAt": new Date(),
        "deliveryConfirmedByCustomer.confirmedVia": "admin_override",
        "deliveryConfirmedByCustomer.adminOverrideBy": adminId,
      },
    },
    { new: true },
  );

  if (!order) {
    const error = new Error("Order not eligible to be force-marked delivered");
    error.statusCode = 404;
    throw error;
  }

  emitOrderStatusUpdate(order.orderId, { workflowStatus: WORKFLOW_STATUS.DELIVERED }, order.customer);
  return order;
}

/**
 * Ecommerce counterpart to orderWorkflowService.sellerAcceptAtomic — same
 * SELLER_PENDING guard conditions, but transitions to SELLER_ACCEPTED (no
 * delivery-search/rider-broadcast machinery) and then hands off to the
 * Shiprocket push/AWB/pickup sequence.
 */
export async function sellerAcceptAtomic(sellerId, orderId) {
  orderId = await requireCanonicalOrderId(orderId);
  const now = new Date();

  const updated = await Order.findOneAndUpdate(
    {
      orderId,
      seller: sellerId,
      workflowVersion: { $gte: 2 },
      workflowStatus: WORKFLOW_STATUS.SELLER_PENDING,
      sellerPendingExpiresAt: { $gt: now },
      $or: [{ paymentMode: { $ne: "ONLINE" } }, { paymentStatus: "PAID" }],
    },
    {
      $set: {
        workflowStatus: WORKFLOW_STATUS.SELLER_ACCEPTED,
        status: legacyStatusFromWorkflow(WORKFLOW_STATUS.SELLER_ACCEPTED),
        sellerAcceptedAt: now,
      },
      $unset: { expiresAt: 1 },
    },
    { new: true },
  );

  if (!updated) {
    const err = new Error("Order not available for acceptance or expired");
    err.statusCode = 409;
    throw err;
  }

  emitOrderStatusUpdate(
    updated.orderId,
    { workflowStatus: WORKFLOW_STATUS.SELLER_ACCEPTED },
    updated.customer,
  );

  // Fulfillment continues asynchronously to the caller — a Shiprocket
  // outage shouldn't fail the seller's "accept" action itself. Failures
  // are logged; the order stays visibly at SELLER_ACCEPTED for retry.
  handleSellerAccept(updated).catch((error) => {
    logger.error(
      `[shiprocketWorkflowService] Fulfillment kickoff failed for ${updated.orderId}: ${error.message}`,
    );
  });

  return updated;
}

// ---------------------------------------------------------------------------
// DB-driven Shiprocket operations (admin panel + customer address change).
// Each one loads the Order from MongoDB, builds the Shiprocket payload from
// it, and saves Shiprocket's answer back on order.shipment.
// ---------------------------------------------------------------------------

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function shiprocketErrorMessage(error) {
  const data = error?.response?.data;
  if (data?.errors && typeof data.errors === "object") {
    return Object.values(data.errors).flat().join(", ");
  }
  return data?.message || error?.message || "Request failed";
}

// Turns a Shiprocket HTTP failure into a clean 400/502 with Shiprocket's message.
async function callShiprocket(fn) {
  try {
    return await fn();
  } catch (error) {
    if (error.statusCode) throw error;
    const status = error.response?.status;
    throw httpError(status && status < 500 ? 400 : 502, `Shiprocket: ${shiprocketErrorMessage(error)}`);
  }
}

async function loadEcommerceOrder(routeParam, { customerId } = {}) {
  const orderId = await requireCanonicalOrderId(routeParam);
  const query = { orderId };
  if (customerId) query.customer = customerId;
  const order = await Order.findOne(query).populate("customer", "email").lean();
  if (!order) throw httpError(404, "Order not found");
  if (order.businessType !== "ecommerce") {
    throw httpError(400, "Shiprocket is used only for e-commerce orders");
  }
  return { ...order, customerEmail: order.customerEmail || order.customer?.email || undefined };
}

function requireShiprocketOrder(order) {
  if (!order.shipment?.shiprocketOrderId) {
    throw httpError(409, "Order is not created on Shiprocket yet");
  }
}

function splitName(fullName = "") {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] || "Customer", last: parts.slice(1).join(" ") };
}

function toNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

async function getPickupLocation() {
  const nickname = getPickupLocationNickname();
  const result = await shiprocketApi.listPickupLocations();
  const list = result?.data?.shipping_address || [];
  const match = list.find(
    (loc) => String(loc.pickup_location || "").toLowerCase() === nickname.toLowerCase(),
  );
  if (!match) throw httpError(500, `Pickup location "${nickname}" not found on Shiprocket`);
  return match;
}

async function getChannelId() {
  try {
    const result = await shiprocketApi.listChannels();
    return result?.data?.[0]?.id;
  } catch {
    return undefined;
  }
}

async function buildEnrichedPayload(order) {
  return enrichPayloadFromPincode(buildShiprocketOrderPayload(order));
}

const RETURNABLE_STATUSES = [
  WORKFLOW_STATUS.DELIVERED_PENDING_CONFIRMATION,
  WORKFLOW_STATUS.DELIVERED,
];

const ADDRESS_LOCKED_STATUSES = [
  WORKFLOW_STATUS.SHIPPED,
  WORKFLOW_STATUS.IN_TRANSIT,
  WORKFLOW_STATUS.OUT_FOR_DELIVERY_COURIER,
  WORKFLOW_STATUS.DELIVERED_PENDING_CONFIRMATION,
  WORKFLOW_STATUS.DELIVERED,
  WORKFLOW_STATUS.RTO,
  WORKFLOW_STATUS.CANCELLED,
];

/** Create Custom Order — manual retry for an accepted order whose push failed. */
export async function createShiprocketOrderFromDb(routeParam) {
  const order = await loadEcommerceOrder(routeParam);
  if (order.shipment?.shiprocketOrderId) {
    throw httpError(409, "Order is already created on Shiprocket");
  }
  if (order.workflowStatus !== WORKFLOW_STATUS.SELLER_ACCEPTED) {
    throw httpError(409, "Order must be accepted by the seller first");
  }

  const payload = await buildEnrichedPayload(order);
  const result = await callShiprocket(() => shiprocketApi.pushOrder(payload));
  if (!result?.order_id) {
    throw httpError(400, `Shiprocket: ${result?.message || "order was not created"}`);
  }

  const extraSet = { "shipment.shiprocketOrderId": String(result.order_id) };
  if (result.shipment_id) extraSet["shipment.shipmentId"] = String(result.shipment_id);
  const updated = await transitionTo(order.orderId, WORKFLOW_STATUS.SHIPMENT_CREATED, extraSet);

  emitOrderStatusUpdate(
    order.orderId,
    { workflowStatus: WORKFLOW_STATUS.SHIPMENT_CREATED },
    updated?.customer,
  );
  return { order: updated, shiprocket: result };
}

/** Update Order — re-sends the order (items/amounts) from the DB, before AWB. */
export async function updateShiprocketOrderFromDb(routeParam) {
  const order = await loadEcommerceOrder(routeParam);
  requireShiprocketOrder(order);
  if (order.shipment?.awbCode) {
    throw httpError(409, "Order can't be updated after the AWB is assigned");
  }
  const payload = await buildEnrichedPayload(order);
  const result = await callShiprocket(() => shiprocketApi.updateOrder(payload));
  return { order, shiprocket: result };
}

/**
 * Update Customer Delivery Address — saves the new address on the order and,
 * when the order is already on Shiprocket, updates it there first.
 */
export async function updateShiprocketDeliveryAddress(routeParam, input = {}, { customerId } = {}) {
  const order = await loadEcommerceOrder(routeParam, { customerId });
  if (ADDRESS_LOCKED_STATUSES.includes(order.workflowStatus) || order.shipment?.cancelledAt) {
    throw httpError(409, "Delivery address can't be changed now");
  }

  const name = String(input.name || "").trim();
  const phone = normalizePhone(input.phone);
  const line1 = String(input.address || "").trim();
  const line2 = String(input.address2 || input.landmark || "").trim();
  const pincode = String(input.pincode || "").trim();
  const alternatePhone = normalizePhone(input.alternatePhone);

  if (!name) throw httpError(400, "Name is required");
  if (!/^\d{10}$/.test(phone)) throw httpError(400, "Enter a valid 10-digit phone number");
  if (!line1) throw httpError(400, "Address is required");
  if (!/^\d{6}$/.test(pincode)) throw httpError(400, "Enter a valid 6-digit pincode");

  const location = {
    shipping_pincode: pincode,
    shipping_city: String(input.city || "").trim(),
    shipping_state: String(input.state || "").trim(),
  };
  await enrichPayloadFromPincode(location, "shipping");
  if (!location.shipping_city || !location.shipping_state) {
    throw httpError(400, "Could not find city/state for this pincode");
  }

  let shiprocketResult = null;
  if (order.shipment?.shiprocketOrderId) {
    const payload = {
      order_id: Number(order.shipment.shiprocketOrderId),
      shipping_customer_name: name,
      shipping_phone: phone,
      shipping_address: line1,
      shipping_address_2: line2,
      shipping_city: location.shipping_city,
      shipping_state: location.shipping_state,
      shipping_country: "India",
      shipping_pincode: pincode,
    };
    if (order.customerEmail) payload.shipping_email = order.customerEmail;
    if (/^\d{10}$/.test(alternatePhone)) payload.billing_alternate_phone = alternatePhone;
    shiprocketResult = await callShiprocket(() => shiprocketApi.updateDeliveryAddress(payload));
  }

  // Same shape checkout writes: the pincode lives inside `city`.
  const updated = await Order.findOneAndUpdate(
    { orderId: order.orderId },
    {
      $set: {
        "address.name": name,
        "address.phone": phone,
        "address.address": line1,
        "address.landmark": line2,
        "address.city": `${location.shipping_city} ${pincode}`,
      },
    },
    { new: true },
  );
  return { order: updated, shiprocket: shiprocketResult };
}

/** Cancel an Order on Shiprocket (also cancels the courier booking if any). */
export async function cancelShiprocketOrder(routeParam) {
  const order = await loadEcommerceOrder(routeParam);
  requireShiprocketOrder(order);
  if (order.shipment?.cancelledAt) {
    throw httpError(409, "Order is already cancelled on Shiprocket");
  }
  const result = await callShiprocket(() =>
    shiprocketApi.cancelOrders([Number(order.shipment.shiprocketOrderId)]),
  );
  const updated = await Order.findOneAndUpdate(
    { orderId: order.orderId },
    { $set: { "shipment.cancelledAt": new Date(), "shipment.trackingStatus": "CANCELLED" } },
    { new: true },
  );
  return { order: updated, shiprocket: result };
}

/**
 * Generate AWB for Shipment — forward shipment, or the return shipment when
 * type === "return". Books the courier and charges the Shiprocket wallet.
 */
export async function assignShiprocketAwb(routeParam, { courierId, type } = {}) {
  const order = await loadEcommerceOrder(routeParam);
  const isReturn = type === "return";
  const shipmentId = isReturn ? order.shipment?.returnShipmentId : order.shipment?.shipmentId;

  if (!shipmentId) {
    throw httpError(409, isReturn ? "Create the return order first" : "Order is not created on Shiprocket yet");
  }
  if (isReturn ? order.shipment?.returnAwbCode : order.shipment?.awbCode) {
    throw httpError(409, "AWB is already assigned");
  }

  const args = { shipmentId: Number(shipmentId), courierId: courierId ? Number(courierId) : undefined };
  const result = await callShiprocket(() =>
    isReturn ? shiprocketApi.assignReturnAwb(args) : shiprocketApi.assignAwb(args),
  );
  const awbData = result?.response?.data || result || {};
  if (!awbData.awb_code) {
    throw httpError(
      400,
      `Shiprocket: ${awbData.awb_assign_error || result?.message || "AWB was not assigned"}`,
    );
  }

  const set = isReturn
    ? { "shipment.returnAwbCode": awbData.awb_code }
    : {
        "shipment.awbCode": awbData.awb_code,
        "shipment.courierName": awbData.courier_name,
        "shipment.courierId": awbData.courier_company_id,
      };
  const updated = await Order.findOneAndUpdate({ orderId: order.orderId }, { $set: set }, { new: true });
  return { order: updated, shiprocket: result };
}

/** Create a Return Order — customer address -> our pickup location (warehouse). */
export async function createShiprocketReturn(routeParam) {
  const order = await loadEcommerceOrder(routeParam);
  if (!RETURNABLE_STATUSES.includes(order.workflowStatus)) {
    throw httpError(409, "Only delivered orders can be returned");
  }
  if (order.shipment?.returnShiprocketOrderId) {
    throw httpError(409, "Return order already created");
  }

  const base = await buildEnrichedPayload(order);
  const warehouse = await callShiprocket(getPickupLocation);
  const channelId = await getChannelId();
  const customer = splitName(base.billing_customer_name);

  const payload = {
    order_id: `${order.orderId}-R`,
    order_date: todayDate(),
    pickup_customer_name: customer.first,
    pickup_last_name: customer.last,
    pickup_address: base.billing_address,
    pickup_address_2: order.address?.landmark || "",
    pickup_city: base.billing_city,
    pickup_state: base.billing_state,
    pickup_country: "India",
    pickup_pincode: base.billing_pincode,
    pickup_email: base.billing_email,
    pickup_phone: base.billing_phone,
    pickup_isd_code: "91",
    shipping_customer_name: warehouse.name || warehouse.pickup_location,
    shipping_last_name: "",
    shipping_address: warehouse.address,
    shipping_address_2: warehouse.address_2 || "",
    shipping_city: warehouse.city,
    shipping_country: warehouse.country || "India",
    shipping_pincode: warehouse.pin_code,
    shipping_state: warehouse.state,
    shipping_email: warehouse.email,
    shipping_isd_code: "91",
    shipping_phone: normalizePhone(warehouse.phone),
    order_items: base.order_items.map((item) => ({ ...item, discount: 0, qc_enable: false })),
    payment_method: "PREPAID",
    total_discount: 0,
    sub_total: base.sub_total,
    length: DEFAULT_PACKAGE_DIMENSIONS_CM.length,
    breadth: DEFAULT_PACKAGE_DIMENSIONS_CM.breadth,
    height: DEFAULT_PACKAGE_DIMENSIONS_CM.height,
    weight: DEFAULT_PACKAGE_WEIGHT_KG,
  };
  if (channelId) payload.channel_id = channelId;

  const result = await callShiprocket(() => shiprocketApi.createReturnOrder(payload));
  if (!result?.order_id) {
    throw httpError(400, `Shiprocket: ${result?.message || "return order was not created"}`);
  }

  const set = {
    "shipment.returnShiprocketOrderId": String(result.order_id),
    "shipment.returnCreatedAt": new Date(),
  };
  if (result.shipment_id) set["shipment.returnShipmentId"] = String(result.shipment_id);
  const updated = await Order.findOneAndUpdate({ orderId: order.orderId }, { $set: set }, { new: true });
  return { order: updated, shiprocket: result };
}

/** Create Exchange Order — same items picked up from and re-shipped to the customer. */
export async function createShiprocketExchange(routeParam, { returnReason } = {}) {
  const order = await loadEcommerceOrder(routeParam);
  requireShiprocketOrder(order);
  if (!RETURNABLE_STATUSES.includes(order.workflowStatus)) {
    throw httpError(409, "Only delivered orders can be exchanged");
  }
  if (order.shipment?.exchangeCreatedAt) {
    throw httpError(409, "Exchange order already created");
  }

  const base = await buildEnrichedPayload(order);
  const warehouse = await callShiprocket(getPickupLocation);
  const channelId = await getChannelId();
  const details = await callShiprocket(() =>
    shiprocketApi.getOrderDetails(order.shipment.shiprocketOrderId),
  );
  const products = details?.data?.products || [];
  const customer = splitName(base.billing_customer_name);

  const buyer = (prefix) => ({
    [`${prefix}_first_name`]: customer.first,
    [`${prefix}_last_name`]: customer.last,
    [`${prefix}_email`]: base.billing_email,
    [`${prefix}_address`]: base.billing_address,
    [`${prefix}_address_2`]: order.address?.landmark || "",
    [`${prefix}_city`]: base.billing_city,
    [`${prefix}_state`]: base.billing_state,
    [`${prefix}_country`]: "India",
    [`${prefix}_phone`]: base.billing_phone,
    [`${prefix}_pincode`]: base.billing_pincode,
  });

  const payload = {
    order_items: base.order_items.map((item) => {
      const match = products.find((p) => String(p.sku) === String(item.sku)) || {};
      return {
        name: item.name,
        selling_price: item.selling_price,
        units: item.units,
        sku: item.sku,
        hsn: "",
        brand: "",
        color: "",
        exchange_item_id: match.id ? String(match.id) : "",
        exchange_item_name: item.name,
        exchange_item_sku: item.sku,
        qc_enable: false,
      };
    }),
    ...buyer("buyer_pickup"),
    ...buyer("buyer_shipping"),
    seller_pickup_location_id: warehouse.id,
    seller_shipping_location_id: warehouse.id,
    exchange_order_id: `${order.orderId}-EX`,
    return_order_id: `${order.orderId}-EXR`,
    payment_method: "prepaid",
    order_date: todayDate(),
    existing_order_id: order.orderId,
    return_reason: toNumber(returnReason, 29),
    sub_total: base.sub_total,
    total_discount: 0,
    exchange_length: DEFAULT_PACKAGE_DIMENSIONS_CM.length,
    exchange_breadth: DEFAULT_PACKAGE_DIMENSIONS_CM.breadth,
    exchange_height: DEFAULT_PACKAGE_DIMENSIONS_CM.height,
    exchange_weight: DEFAULT_PACKAGE_WEIGHT_KG,
    return_length: DEFAULT_PACKAGE_DIMENSIONS_CM.length,
    return_breadth: DEFAULT_PACKAGE_DIMENSIONS_CM.breadth,
    return_height: DEFAULT_PACKAGE_DIMENSIONS_CM.height,
    return_weight: DEFAULT_PACKAGE_WEIGHT_KG,
    qc_check: "false",
  };
  if (channelId) payload.channel_id = channelId;

  const result = await callShiprocket(() => shiprocketApi.createExchangeOrder(payload));
  if (result?.success === false) {
    throw httpError(400, `Shiprocket: ${result?.message || "exchange order was not created"}`);
  }

  const data = result?.data || result || {};
  const set = { "shipment.exchangeCreatedAt": new Date() };
  const exchangeOrderId = data.exchange_order_id ?? data.order_id;
  const exchangeShipmentId = data.exchange_shipment_id ?? data.shipment_id;
  if (exchangeOrderId) set["shipment.exchangeShiprocketOrderId"] = String(exchangeOrderId);
  if (exchangeShipmentId) set["shipment.exchangeShipmentId"] = String(exchangeShipmentId);
  const updated = await Order.findOneAndUpdate({ orderId: order.orderId }, { $set: set }, { new: true });
  return { order: updated, shiprocket: result };
}

/** Update Return Order — package size/weight or warehouse of the return. */
export async function updateShiprocketReturn(routeParam, input = {}) {
  const order = await loadEcommerceOrder(routeParam);
  if (!order.shipment?.returnShiprocketOrderId) {
    throw httpError(409, "Return order is not created yet");
  }
  const action =
    Array.isArray(input.action) && input.action.length
      ? input.action.map((a) => String(a))
      : ["product_details"];

  const payload = {
    order_id: order.shipment.returnShiprocketOrderId,
    action,
    length: toNumber(input.length, DEFAULT_PACKAGE_DIMENSIONS_CM.length),
    breadth: toNumber(input.breadth, DEFAULT_PACKAGE_DIMENSIONS_CM.breadth),
    height: toNumber(input.height, DEFAULT_PACKAGE_DIMENSIONS_CM.height),
    weight: toNumber(input.weight, DEFAULT_PACKAGE_WEIGHT_KG),
  };
  if (input.returnWarehouseId) payload.return_warehouse_id = Number(input.returnWarehouseId);

  const result = await callShiprocket(() => shiprocketApi.updateReturnOrder(payload));
  if (result?.success === false) {
    throw httpError(400, `Shiprocket: ${result?.message || "return order was not updated"}`);
  }
  return { order, shiprocket: result };
}

/** Get Specific Order Details — by our order id, read live from Shiprocket. */
export async function getShiprocketOrderDetails(routeParam) {
  const order = await loadEcommerceOrder(routeParam);
  requireShiprocketOrder(order);
  const result = await callShiprocket(() =>
    shiprocketApi.getOrderDetails(order.shipment.shiprocketOrderId),
  );
  return { order, shiprocket: result };
}

const LIST_ORDER_PARAMS = [
  "page", "per_page", "sort", "sort_by", "to", "from", "filter", "filter_by",
  "search", "pickup_location", "channel_id", "updated_from", "updated_to",
];

function pickParams(query = {}, allowed = []) {
  const params = {};
  for (const key of allowed) {
    if (query[key] !== undefined && query[key] !== "") params[key] = String(query[key]);
  }
  return params;
}

/** Get All Orders on the Shiprocket account. */
export async function listShiprocketOrders(query = {}) {
  return callShiprocket(() => shiprocketApi.listOrders(pickParams(query, LIST_ORDER_PARAMS)));
}

/** Get All Return Orders on the Shiprocket account. */
export async function listShiprocketReturns(query = {}) {
  return callShiprocket(() =>
    shiprocketApi.listReturnOrders(pickParams(query, ["page", "per_page", "search"])),
  );
}

/** Export your orders — Shiprocket emails the CSV link to the account email. */
export async function exportShiprocketOrders({ from, to, dateType } = {}) {
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
  if (!isDate(from) || !isDate(to)) {
    throw httpError(400, "from and to dates are required (YYYY-MM-DD)");
  }
  return callShiprocket(() =>
    shiprocketApi.exportOrders({
      action: "all_orders",
      from,
      to,
      date_type: dateType === "date_updated_at" ? "date_updated_at" : "date_created_at",
    }),
  );
}

/** Token Logout — invalidates the cached Shiprocket token. */
export async function logoutShiprocketToken() {
  return callShiprocket(() => shiprocketApi.logoutAuthToken());
}
