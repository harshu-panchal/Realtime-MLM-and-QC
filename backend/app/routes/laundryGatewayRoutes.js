/**
 * Passes laundry admin requests on to the laundry service (../laundry-backend),
 * which runs as its own process with its own database.
 *
 * Admins and customers log in once, here. This API checks that login and then
 * proves who they are to the laundry service with LAUNDRY_GATEWAY_KEY.
 *
 * Mount these before the body parsers: request bodies are streamed through.
 */
import http from "node:http";
import https from "node:https";
import express from "express";
import { verifyToken, allowRoles } from "../middleware/authMiddleware.js";
import Admin from "../models/admin.js";
import Customer from "../models/customer.js";
import logger from "../services/logger.js";

const DEFAULT_SERVICE_URL = "http://localhost:5001";
const MIN_KEY_LENGTH = 32;
const TIMEOUT_MS = 30_000;
const REQUEST_HEADERS = ["accept", "content-type", "content-length", "transfer-encoding"];
const RESPONSE_HEADERS = ["content-type", "content-length", "content-disposition", "cache-control"];

// The laundry service reads errors from an "error" field.
const fail = (res, status, error) => res.status(status).json({ success: false, error, message: error });

function serviceUrl(path) {
  const base = (process.env.LAUNDRY_API_URL || DEFAULT_SERVICE_URL).replace(/\/+$/, "");
  return new URL(`${base}${path}`);
}

function forward(req, res, url, extraHeaders = {}) {
  const headers = { ...extraHeaders };
  for (const name of REQUEST_HEADERS) {
    if (req.headers[name]) headers[name] = req.headers[name];
  }

  const client = url.protocol === "https:" ? https : http;
  const upstream = client.request(url, { method: req.method, headers }, (reply) => {
    res.status(reply.statusCode || 502);
    for (const name of RESPONSE_HEADERS) {
      if (reply.headers[name]) res.setHeader(name, reply.headers[name]);
    }
    reply.pipe(res);
  });

  upstream.setTimeout(TIMEOUT_MS, () => upstream.destroy(new Error("Timed out")));
  upstream.on("error", (error) => {
    logger.warn("Laundry service request failed", { message: error.message, path: url.pathname });
    if (res.headersSent) return res.destroy();
    return fail(res, 502, "The laundry service is not responding. Start it and try again.");
  });
  req.pipe(upstream);
}

/**
 * The laundry service address for a request under one of its APIs, or null if
 * the path climbs out of that API or asks for the service's own login.
 */
function insideApi(api, path) {
  const root = serviceUrl(`/api/${api}/`).pathname;
  const url = serviceUrl(`/api/${api}${path}`);
  const allowed = url.pathname.startsWith(root) && !url.pathname.startsWith(`${root}auth/`);
  return allowed ? url : null;
}

/** Answers with an error and returns null if the shared key is not configured. */
function gatewayKey(res) {
  const key = process.env.LAUNDRY_GATEWAY_KEY || "";
  if (key.length >= MIN_KEY_LENGTH) return key;
  fail(res, 503, "Laundry is not set up: LAUNDRY_GATEWAY_KEY is missing on the server.");
  return null;
}

/** /api/laundry-admin/* → the laundry service's /api/admin/* (admins only). */
export const laundryAdminGateway = express.Router();

laundryAdminGateway.use(verifyToken, allowRoles("admin"));
laundryAdminGateway.use(async (req, res) => {
  const key = gatewayKey(res);
  if (!key) return undefined;
  const url = insideApi("admin", req.url);
  if (!url) return fail(res, 404, "Not found");

  // Recorded by the laundry service against the changes this admin makes.
  const admin = await Admin.findById(req.user.id)
    .select("email")
    .lean()
    .catch(() => null);

  return forward(req, res, url, {
    "x-gateway-key": key,
    "x-gateway-role": "admin",
    "x-admin-email": admin?.email || `admin:${req.user.id}`,
  });
});

/** /api/laundry-app/* → the laundry service's /api/customer/* (customers only). */
export const laundryCustomerGateway = express.Router();

laundryCustomerGateway.use(verifyToken, allowRoles("customer", "user"));
laundryCustomerGateway.use(async (req, res) => {
  const key = gatewayKey(res);
  if (!key) return undefined;
  const url = insideApi("customer", req.url);
  if (!url) return fail(res, 404, "Not found");

  let customer;
  try {
    customer = await Customer.findById(req.user.id).select("name isActive +verifiedPhone").lean();
  } catch (error) {
    logger.warn("Laundry customer lookup failed", { message: error.message });
    return fail(res, 500, "Could not open your account. Try again.");
  }
  if (!customer || customer.isActive === false) return fail(res, 403, "This account is not active.");
  // Laundry accounts belong to a phone number, so only one that passed OTP will
  // do. The profile's number can be edited without an OTP.
  if (!customer.verifiedPhone) {
    return fail(res, 403, "Log out and log in again to use laundry.");
  }

  return forward(req, res, url, {
    "x-gateway-key": key,
    "x-gateway-role": "customer",
    "x-customer-phone": customer.verifiedPhone,
    // Names can use any script, which headers cannot carry as they are.
    "x-customer-name": encodeURIComponent(customer.name || ""),
    ...(req.headers["x-referral-code"] && { "x-referral-code": req.headers["x-referral-code"] }),
  });
});

/**
 * /api/laundry-driver/* → the laundry service's /api/driver/*. Drivers log in at
 * the laundry service itself, so their own token is passed on and checked there.
 */
export const laundryDriverGateway = express.Router();

laundryDriverGateway.use((req, res) => {
  const root = serviceUrl("/api/driver/").pathname;
  const url = serviceUrl(`/api/driver${req.url}`);
  if (!url.pathname.startsWith(root)) return fail(res, 404, "Not found");
  const { authorization } = req.headers;
  return forward(req, res, url, authorization ? { authorization } : {});
});

/**
 * /api/laundry-seller/* → the laundry service's /api/seller/*. Like drivers,
 * laundry shops log in at the laundry service itself.
 */
export const laundrySellerGateway = express.Router();

laundrySellerGateway.use((req, res) => {
  const root = serviceUrl("/api/seller/").pathname;
  const url = serviceUrl(`/api/seller${req.url}`);
  if (!url.pathname.startsWith(root)) return fail(res, 404, "Not found");
  const { authorization } = req.headers;
  return forward(req, res, url, authorization ? { authorization } : {});
});

/** Banner and offer pictures. Public, because <img> tags cannot send a login. */
export const laundryMediaGateway = express.Router();

// What the laundry service shows to anyone: the banner list and the policies.
laundryMediaGateway.get("/banners", (req, res) => forward(req, res, serviceUrl("/api/banners")));
laundryMediaGateway.get("/content/user", (req, res) => forward(req, res, serviceUrl("/api/content/user")));

laundryMediaGateway.get("/content/driver", (req, res) => forward(req, res, serviceUrl("/api/content/driver")));

laundryMediaGateway.get("/:kind/:id/image", (req, res) => {
  const { kind, id } = req.params;
  if (!["banners", "offers", "categories", "subcategories"].includes(kind) || !/^[a-f0-9]{24}$/i.test(id)) {
    return fail(res, 404, "Not found");
  }
  return forward(req, res, serviceUrl(`/api/${kind}/${id}/image`));
});
