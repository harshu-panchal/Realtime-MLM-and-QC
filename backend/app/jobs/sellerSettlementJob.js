import logger from "../services/logger.js";
import { runSellerSettlements } from "../services/sellerSettlementService.js";

/**
 * Automatic daily seller bank settlement. Runs every few minutes; the service
 * itself only creates settlements after the IST time set by admin
 * (Setting.sellerSettlementTime, when Setting.sellerSettlementEnabled is on),
 * at most once per seller per day, and retries provider calls that did not finish.
 */
const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;

export const getSellerSettlementJobInterval = () =>
  Math.max(60 * 1000, parseInt(process.env.SELLER_SETTLEMENT_JOB_INTERVAL_MS || "", 10) || DEFAULT_INTERVAL_MS);

export const isSellerSettlementJobEnabled = () =>
  String(process.env.SELLER_SETTLEMENT_JOB_ENABLED ?? "true").toLowerCase() !== "false";

export const getSellerSettlementJobHandler = () => async () => {
  try {
    const result = await runSellerSettlements();
    if (result.created || result.dispatched) {
      logger.info("Seller settlement job", result);
    }
  } catch (error) {
    logger.error("Seller settlement job failed", { error: error.message });
  }
};
