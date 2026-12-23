import jwt from "jsonwebtoken";
import handleResponse from "../utils/helper.js";
import Seller from "../models/seller.js";
import Customer from "../models/customer.js";

function extractJwtFromHeaders(req) {
  const authHeader = String(req.headers.authorization || "").trim();
  if (authHeader) {
    const parts = authHeader.split(/\s+/);
    if (parts.length >= 2 && /^bearer$/i.test(parts[0])) {
      return parts[1];
    }

    // Allow raw JWT in Authorization header for non-standard clients.
    // Still requires signature verification so it doesn't weaken auth.
    if (authHeader.split(".").length === 3) {
      return authHeader;
    }
  }

  const xAccessToken = String(req.headers["x-access-token"] || "").trim();
  if (xAccessToken && xAccessToken.split(".").length === 3) {
    return xAccessToken;
  }

  return null;
}

/* ===============================
   Verify Token
================================ */
export const verifyToken = async (req, res, next) => {
  try {
    const token = extractJwtFromHeaders(req);

    if (!token) {
      return handleResponse(res, 401, "Unauthorized, token missing");
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Customer suspended by admin: signed out (the login screen shows the reason).
    if (decoded?.role === "customer") {
      const customer = await Customer.findById(decoded.id).select("isSuspended suspensionReason").lean();
      if (customer?.isSuspended) {
        return handleResponse(res, 401, `Your account has been suspended by Admin. Reason: ${customer.suspensionReason || "Policy violation"}`, { accountSuspended: true });
      }
    }

    req.user = decoded; // { id, role }
    renewTokenIfAging(res, decoded);
    next();
  } catch (error) {
    return handleResponse(res, 401, "Invalid or expired token");
  }
};

/* ===============================
   Keep active sessions signed in: once half of a token's life has passed,
   send a fresh one in the X-Refreshed-Token header (the web client stores it).
================================ */
const RENEWABLE_ROLES = new Set(["customer", "seller", "delivery", "admin"]);

function renewTokenIfAging(res, decoded) {
  try {
    if (!RENEWABLE_ROLES.has(decoded?.role) || !decoded.exp || !decoded.iat) return;
    const now = Math.floor(Date.now() / 1000);
    const lifetime = decoded.exp - decoded.iat;
    if (decoded.exp - now > lifetime / 2) return;
    const fresh = jwt.sign(
      { id: decoded.id, role: decoded.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || "30d" },
    );
    res.setHeader("X-Refreshed-Token", fresh);
  } catch {
    // Renewal is best effort; the current token is still valid.
  }
}

/* ===============================
   Optional Verify Token (for public routes that need user context)
================================ */
export const optionalVerifyToken = (req, res, next) => {
  try {
    const token = extractJwtFromHeaders(req);

    if (token) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded; // { id, role }
      } catch (error) {
        // Token is invalid, but we don't block the request
        req.user = null;
      }
    }

    next();
  } catch (error) {
    // Don't block the request, just continue without user
    next();
  }
};

/* ===============================
   Role Based Access
================================ */
export const allowRoles = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return handleResponse(res, 403, "Access denied");
    }
    next();
  };
};

/* ===============================
   Ensure seller can access seller-only operational routes
================================ */
export const requireApprovedSeller = async (req, res, next) => {
  try {
    if (req.user?.role !== "seller") {
      return next();
    }

    const seller = await Seller.findById(req.user.id)
      .select("isVerified isActive applicationStatus rejectionReason walletSuspended")
      .lean();

    if (!seller) {
      return handleResponse(res, 401, "Seller account not found");
    }

    const applicationStatus =
      seller.applicationStatus || (seller.isVerified ? "approved" : "pending");
    const isApproved =
      seller.isVerified === true &&
      seller.isActive === true &&
      applicationStatus === "approved";

    if (!isApproved) {
      let message = "Seller account is pending admin approval.";
      if (applicationStatus === "suspended" && seller.walletSuspended) {
        message = seller.rejectionReason || "Your wallet balance is exhausted. Please recharge your wallet (Money Requests page) to activate your shop again.";
      } else if (applicationStatus === "suspended") {
        message = `Seller account has been suspended by Admin. Reason: ${seller.rejectionReason || "Policy violation"}`;
      } else if (applicationStatus === "rejected") {
        message = "Seller application rejected. Please contact admin support.";
      }

      return handleResponse(res, 403, message, {
        applicationStatus,
        isVerified: seller.isVerified === true,
        isActive: seller.isActive === true,
        rejectionReason: seller.rejectionReason || "",
      });
    }

    next();
  } catch (error) {
    return handleResponse(res, 500, "Unable to validate seller approval status");
  }
};
