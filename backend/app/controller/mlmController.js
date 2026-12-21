import handleResponse from "../utils/helper.js";
import {
  placeInTree,
  processBinaryCommission,
  getUserCapStatus,
  getTreeStructure,
  getPoolAndSectionsOverview,
} from "../services/mlmService.js";
import MlmCommissionLog from "../models/mlmCommissionLog.js";
import Setting from "../models/setting.js";
import Customer from "../models/customer.js";

/* ===============================
   GET TREE STRUCTURE
================================ */
export const getTree = async (req, res) => {
  try {
    const entityId = req.params.entityId || req.user?.id || null;
    const tree = await getTreeStructure(entityId);
    return handleResponse(res, 200, "MLM Tree structure fetched successfully", tree);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   CALCULATE & DISTRIBUTE COMMISSION
================================ */
export const calculateCommission = async (req, res) => {
  try {
    const { entityId, entityType, amount, orderId, remarks } = req.body;
    if (!entityId || !entityType || !amount) {
      return handleResponse(res, 400, "entityId, entityType, and amount are required");
    }

    const result = await processBinaryCommission({
      entityId,
      entityType,
      source: remarks || "Manual Commission",
      amount,
      orderId,
      remarks,
    });

    return handleResponse(res, 200, "Commission processed successfully", result);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET USER DAILY CAP STATUS
================================ */
export const getCapStatus = async (req, res) => {
  try {
    const userId = req.params.userId || req.user?.id;
    if (!userId) {
      return handleResponse(res, 400, "userId is required");
    }

    const capStatus = await getUserCapStatus(userId);
    return handleResponse(res, 200, "User daily cap status fetched", capStatus);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET COMMISSION TRANSACTION LOGS
================================ */
export const getCommissionLogs = async (req, res) => {
  try {
    const { page = 1, limit = 20, entityId, entityType } = req.query;
    const filter = {};
    if (entityId) filter.entityId = entityId;
    if (entityType) filter.entityType = entityType;

    const skip = (Math.max(1, parseInt(page, 10)) - 1) * Math.min(50, Math.max(1, parseInt(limit, 10)));
    const perPage = Math.min(50, Math.max(1, parseInt(limit, 10)));

    const [logs, total] = await Promise.all([
      MlmCommissionLog.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(perPage)
        .lean(),
      MlmCommissionLog.countDocuments(filter),
    ]);

    return handleResponse(res, 200, "Commission logs fetched successfully", {
      logs,
      total,
      page: parseInt(page, 10),
      totalPages: Math.ceil(total / perPage) || 1,
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   ADMIN: UPDATE DAILY CAP SETTING
================================ */
export const getDailyCapSetting = async (req, res) => {
  try {
    const [setting, ownCaps] = await Promise.all([
      Setting.findOne().select("userDailyCommissionCap mlmEnabled").lean(),
      Customer.find({ dailyCommissionCap: { $ne: null } }).select("dailyCommissionCap").lean(),
    ]);
    return handleResponse(res, 200, "MLM cap setting fetched", {
      userDailyCommissionCap: Number(setting?.userDailyCommissionCap ?? 25000),
      mlmEnabled: setting?.mlmEnabled !== false,
      // Users with their own capping: { userId: cap }
      userCaps: Object.fromEntries(ownCaps.map((u) => [String(u._id), u.dailyCommissionCap])),
    });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

export const updateDailyCapSetting = async (req, res) => {
  try {
    const { userDailyCommissionCap, mlmEnabled, userId } = req.body;

    // One user's own capping. Empty value → back to the common capping.
    if (userId) {
      const own = userDailyCommissionCap === "" || userDailyCommissionCap === null ? null : Number(userDailyCommissionCap);
      if (own !== null && (!Number.isFinite(own) || own < 0)) {
        return handleResponse(res, 400, "Daily commission cap must be a number of 0 or more");
      }
      const user = await Customer.findByIdAndUpdate(userId, { $set: { dailyCommissionCap: own } }, { new: true })
        .select("name dailyCommissionCap").lean();
      if (!user) return handleResponse(res, 404, "User not found");
      return handleResponse(res, 200, "User capping updated", { userId: String(user._id), dailyCommissionCap: user.dailyCommissionCap });
    }

    const update = {};
    if (userDailyCommissionCap !== undefined) {
      const cap = Number(userDailyCommissionCap);
      if (!Number.isFinite(cap) || cap < 0) {
        return handleResponse(res, 400, "Daily commission cap must be a number of 0 or more");
      }
      update.userDailyCommissionCap = cap;
    }
    if (mlmEnabled !== undefined) update.mlmEnabled = Boolean(mlmEnabled);

    const setting = await Setting.findOneAndUpdate({}, { $set: update }, { new: true, upsert: true });
    return handleResponse(res, 200, "MLM Commission settings updated successfully", setting);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/* ===============================
   GET MLM POOL & SECTIONS (A & B) OVERVIEW
   Total Inflow / 3.60 = Generated IDs
================================ */
export const getMlmOverview = async (req, res) => {
  try {
    const { date } = req.query;
    const overview = await getPoolAndSectionsOverview(date);
    return handleResponse(res, 200, "MLM Pool and Sections overview fetched successfully", overview);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
