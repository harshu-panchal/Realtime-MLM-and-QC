/**
 * The public laundry API. Each /api/laundry-* path is handed to the laundry module
 * (app/laundry), which runs in this process and uses this database.
 *
 * Admins and customers log in once, here. These routes check that login and then
 * tell the laundry module who it is through req.laundryGateway, which only server
 * code can set. Drivers and laundry shops log in at the laundry module itself.
 *
 * Mount these before the body parsers: the laundry module parses its own bodies.
 */
import express from "express";
import { verifyToken, allowRoles } from "../middleware/authMiddleware.js";
import Admin from "../models/admin.js";
import Customer from "../models/customer.js";
import logger from "../services/logger.js";
import { laundryRouter } from "../laundry/index.js";

// The laundry module reads errors from an "error" field.
const fail = (res, status, error) => res.status(status).json({ success: false, error, message: error });

/**
 * The laundry module's path for a request under one of its APIs, or null if the
 * path climbs out of that API or (with own login) asks for that API's own login.
 */
function insideApi(api, url, { allowAuth = false } = {}) {
  const root = `/api/${api}/`;
  const target = new URL(`${root.slice(0, -1)}${url}`, "http://laundry.local");
  const inside = target.pathname.startsWith(root) || target.pathname === root.slice(0, -1);
  if (!inside || (!allowAuth && target.pathname.startsWith(`${root}auth/`))) return null;
  return `${target.pathname}${target.search}`;
}

/** Runs the request through the laundry module at its own path. */
function handOver(req, res, next, path) {
  req.url = path;
  return laundryRouter(req, res, next);
}

/** /api/laundry-admin/* → the laundry module's /api/admin/* (admins only). */
export const laundryAdminGateway = express.Router();

laundryAdminGateway.use(verifyToken, allowRoles("admin"));
laundryAdminGateway.use(async (req, res, next) => {
  const path = insideApi("admin", req.url);
  if (!path) return fail(res, 404, "Not found");

  // Recorded by the laundry module against the changes this admin makes.
  const admin = await Admin.findById(req.user.id)
    .select("email")
    .lean()
    .catch(() => null);

  req.laundryGateway = { role: "admin", email: admin?.email || `admin:${req.user.id}` };
  return handOver(req, res, next, path);
});

/** /api/laundry-app/* → the laundry module's /api/customer/* (customers only). */
export const laundryCustomerGateway = express.Router();

laundryCustomerGateway.use(verifyToken, allowRoles("customer", "user"));
laundryCustomerGateway.use(async (req, res, next) => {
  const path = insideApi("customer", req.url);
  if (!path) return fail(res, 404, "Not found");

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

  req.laundryGateway = {
    role: "customer",
    phone: customer.verifiedPhone,
    name: customer.name || "",
    referralCode: req.headers["x-referral-code"] || "",
  };
  return handOver(req, res, next, path);
});

/**
 * /api/laundry-driver/* → the laundry module's /api/driver/*. Drivers log in at
 * the laundry module itself, with their own token.
 */
export const laundryDriverGateway = express.Router();

laundryDriverGateway.use((req, res, next) => {
  const path = insideApi("driver", req.url, { allowAuth: true });
  if (!path) return fail(res, 404, "Not found");
  return handOver(req, res, next, path);
});

/**
 * /api/laundry-seller/* → the laundry module's /api/seller/*. Like drivers,
 * laundry shops log in at the laundry module itself.
 */
export const laundrySellerGateway = express.Router();

laundrySellerGateway.use((req, res, next) => {
  const path = insideApi("seller", req.url, { allowAuth: true });
  if (!path) return fail(res, 404, "Not found");
  return handOver(req, res, next, path);
});

/** Banner and offer pictures. Public, because <img> tags cannot send a login. */
export const laundryMediaGateway = express.Router();

// What the laundry module shows to anyone: the banner list and the policies.
laundryMediaGateway.get("/banners", (req, res, next) => handOver(req, res, next, "/api/banners"));
laundryMediaGateway.get("/content/user", (req, res, next) => handOver(req, res, next, "/api/content/user"));
laundryMediaGateway.get("/content/driver", (req, res, next) => handOver(req, res, next, "/api/content/driver"));

laundryMediaGateway.get("/:kind/:id/image", (req, res, next) => {
  const { kind, id } = req.params;
  if (!["banners", "offers", "categories", "subcategories"].includes(kind) || !/^[a-f0-9]{24}$/i.test(id)) {
    return fail(res, 404, "Not found");
  }
  return handOver(req, res, next, `/api/${kind}/${id}/image`);
});
