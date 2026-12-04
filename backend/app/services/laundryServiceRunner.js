/**
 * On a developer's machine, runs the laundry service (../laundry-backend) along
 * with this API, so that one `npm run dev` is enough. In production the two are
 * deployed separately and this does nothing.
 *
 * Set LAUNDRY_AUTOSTART=false to run the laundry service yourself.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import logger from "./logger.js";

const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SERVICE_DIR = path.resolve(BACKEND_DIR, "../laundry-backend");
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
const CHECK_EVERY_MS = 5000;
// A service that stops this soon after starting, this often, is not retried.
const QUICK_EXIT_MS = 30_000;
const MAX_QUICK_EXITS = 3;

const isListening = (port) =>
  new Promise((resolve) => {
    const socket = net.connect({ port, host: "localhost" });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(1000, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });

/**
 * The service's environment. This API's settings are left out: both use names
 * such as PORT and MONGODB_URI, and the laundry service must read its own
 * values (above all its own database) from laundry-backend/.env.
 */
function serviceEnv(port) {
  const env = { ...process.env };
  const ownFile = path.join(BACKEND_DIR, ".env");
  const own = fs.existsSync(ownFile) ? Object.keys(dotenv.parse(fs.readFileSync(ownFile))) : [];
  // The payment gateway and Firebase accounts are the same for both services.
  const shared = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "FIREBASE_SERVICE_ACCOUNT"];
  for (const name of [...own, "MONGODB_URI", "MONGO_URI", "UPLOAD_DIR"]) {
    if (!shared.includes(name)) delete env[name];
  }
  // This API can also read its Firebase account from a file in app/config.
  const configDir = path.join(BACKEND_DIR, "app/config");
  const account = fs.readdirSync(configDir).find((name) => /firebase-adminsdk.*\.json$/.test(name));
  if (account && !env.FIREBASE_SERVICE_ACCOUNT) env.FIREBASE_SERVICE_ACCOUNT_FILE ||= path.join(configDir, account);
  return { ...env, PORT: String(port), ADMIN_GATEWAY_KEY: process.env.LAUNDRY_GATEWAY_KEY };
}

/** Why the service cannot be started here, or null if it can. */
function missingSetup() {
  if (!fs.existsSync(path.join(SERVICE_DIR, "index.js"))) return "the laundry-backend folder is missing";
  if (!fs.existsSync(path.join(SERVICE_DIR, "node_modules"))) return "run `npm install` in laundry-backend";
  if (!fs.existsSync(path.join(SERVICE_DIR, ".env"))) return "create laundry-backend/.env (see .env.example)";
  if (!process.env.LAUNDRY_GATEWAY_KEY) return "set LAUNDRY_GATEWAY_KEY in backend/.env";
  return null;
}

export function startLaundryService() {
  if (process.env.NODE_ENV === "production" || process.env.LAUNDRY_AUTOSTART === "false") return;

  const url = new URL(process.env.LAUNDRY_API_URL || "http://localhost:5001");
  // A service on another machine is somebody else's to run.
  if (!LOCAL_HOSTS.includes(url.hostname)) return;
  const port = Number(url.port || 80);

  const problem = missingSetup();
  if (problem) {
    logger.warn(`Laundry service not started: ${problem}`);
    return;
  }

  let child = null;
  let busy = false;
  let quickExits = 0;

  // Starts the service whenever nothing is answering on its port.
  const ensureRunning = async () => {
    if (busy || child) return;
    busy = true;
    const taken = await isListening(port);
    busy = false;
    if (taken || child) return;

    logger.info("Starting the laundry service", { port });
    const startedAt = Date.now();
    child = spawn(process.execPath, ["index.js"], {
      cwd: SERVICE_DIR,
      env: serviceEnv(port),
      stdio: "inherit",
    });
    child.on("error", (error) => logger.warn("Laundry service could not start", { message: error.message }));
    child.on("close", (code) => {
      child = null;
      quickExits = Date.now() - startedAt < QUICK_EXIT_MS ? quickExits + 1 : 0;
      logger.warn("Laundry service stopped", { code });
      if (quickExits >= MAX_QUICK_EXITS) {
        clearInterval(timer);
        logger.warn("Laundry service keeps stopping. Fix the error above, then restart this server.");
      }
    });
  };

  const timer = setInterval(ensureRunning, CHECK_EVERY_MS);
  timer.unref();
  process.once("exit", () => child?.kill());
  ensureRunning();
}
