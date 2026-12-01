/**
 * Passes laundry admin requests on to the laundry service (../laundry-backend),
 * which runs as its own process with its own database.
 *
 * The admin logs in once, here. This API checks that login and then proves who
 * it is to the laundry service with LAUNDRY_GATEWAY_KEY.
 *
 * Mount these before the body parsers: request bodies are streamed through.
 */
import http from "node:http";
import https from "node:https";
import express from "express";
import { verifyToken, allowRoles } from "../middleware/authMiddleware.js";
import Admin from "../models/admin.js";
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

/** /api/laundry-admin/* → the laundry service's /api/admin/* (admins only). */
export const laundryAdminGateway = express.Router();

laundryAdminGateway.use(verifyToken, allowRoles("admin"));
laundryAdminGateway.use(async (req, res) => {
  const key = process.env.LAUNDRY_GATEWAY_KEY || "";
  if (key.length < MIN_KEY_LENGTH) {
    return fail(res, 503, "Laundry is not set up: LAUNDRY_GATEWAY_KEY is missing on the server.");
  }

  const url = serviceUrl(`/api/admin${req.url}`);
  // Refuses paths that climb out of the admin API, and the service's own login.
  if (!url.pathname.includes("/api/admin/") || url.pathname.includes("/api/admin/auth/")) {
    return fail(res, 404, "Not found");
  }

  // Recorded by the laundry service against the changes this admin makes.
  const admin = await Admin.findById(req.user.id)
    .select("email")
    .lean()
    .catch(() => null);

  return forward(req, res, url, {
    "x-gateway-key": key,
    "x-admin-email": admin?.email || `admin:${req.user.id}`,
  });
});

/** Banner and offer pictures. Public, because <img> tags cannot send a login. */
export const laundryMediaGateway = express.Router();

laundryMediaGateway.get("/:kind/:id/image", (req, res) => {
  const { kind, id } = req.params;
  if (!["banners", "offers"].includes(kind) || !/^[a-f0-9]{24}$/i.test(id)) {
    return fail(res, 404, "Not found");
  }
  return forward(req, res, serviceUrl(`/api/${kind}/${id}/image`));
});
