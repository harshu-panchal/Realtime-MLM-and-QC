import Joi from "joi";
import Setting from "../models/setting.js";
import handleResponse from "../utils/helper.js";
import { buildKey, getOrSet, getTTL, invalidate } from "../services/cacheService.js";
import { uploadToCloudinary } from "../services/mediaService.js";
import {
  DEFAULT_PRODUCT_APPROVAL_CONFIG,
  normalizeProductApprovalConfig,
} from "../services/productModerationService.js";

/** Allowed keys for settings update (strip unknown keys) */
const ALLOWED_KEYS = [
  "appName",
  "supportEmail",
  "supportPhone",
  "currencySymbol",
  "currencyCode",
  "timezone",
  "logoUrl",
  "faviconUrl",
  "customerSplashImage",
  "deliverySplashImage",
  "primaryColor",
  "secondaryColor",
  "companyName",
  "taxId",
  "address",
  "facebook",
  "twitter",
  "instagram",
  "linkedin",
  "youtube",
  "playStoreLink",
  "appStoreLink",
  "metaTitle",
  "metaDescription",
  "metaKeywords",
  "keywords",
  "returnDeliveryCommission",
  "deliveryPricingMode",
  "pricingMode",
  "customerBaseDeliveryFee",
  "riderBasePayout",
  "baseDeliveryCharge",
  "baseDistanceCapacityKm",
  "incrementalKmSurcharge",
  "deliveryPartnerRatePerKm",
  "fleetCommissionRatePerKm",
  "fixedDeliveryFee",
  "handlingFeeStrategy",
  "codEnabled",
  "onlineEnabled",
  "lowStockAlertsEnabled",
  "productApproval",
  "categoriesBanner",
  "homeVideoBanner",
  "vendorRegistrationFee",
  "riderRegistrationFee",
  "riderDailySubscriptionFee",
  "riderBaseEarning",
  "userWeeklySubscriptionFee",
  "withdrawalTdsPercent",
  "withdrawalServiceChargePercent",
  "withdrawalAdminChargePercent",
  "withdrawalQuickTransferPercent",
  "sellerSubscriptionFee",
  "sellerSubscriptionValidityDays",
  "posCommissionPercent",
  "sellerMinWalletBalance",
  "sellerMinWalletRecharge",
  "companyBankDetails",
  "walletDepositMinAmount",
  "sellerSettlementEnabled",
  "sellerSettlementTime",
  "sellerSettlementMinAmount",
];

function flattenForMongoSet(prefix, value, target) {
  if (value === undefined) return;

  const isPlainObject =
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    !(value instanceof Date);

  if (!isPlainObject) {
    target[prefix] = value;
    return;
  }

  const keys = Object.keys(value);
  if (!keys.length) {
    target[prefix] = value;
    return;
  }

  for (const key of keys) {
    flattenForMongoSet(`${prefix}.${key}`, value[key], target);
  }
}

/** Joi schema for validating settings update payload */
const updateSettingsSchema = Joi.object({
  appName: Joi.string().allow("").max(200),
  supportEmail: Joi.string().email().allow("").max(200),
  supportPhone: Joi.string().allow("").max(50),
  currencySymbol: Joi.string().allow("").max(10),
  currencyCode: Joi.string().allow("").max(10),
  timezone: Joi.string().allow("").max(100),
  logoUrl: Joi.string().allow("").max(2000),
  faviconUrl: Joi.string().allow("").max(2000),
  customerSplashImage: Joi.string().allow("").max(2000),
  deliverySplashImage: Joi.string().allow("").max(2000),
  primaryColor: Joi.string().allow("").max(50),
  secondaryColor: Joi.string().allow("").max(50),
  companyName: Joi.string().allow("").max(200),
  taxId: Joi.string().allow("").max(100),
  address: Joi.string().allow("").max(500),
  facebook: Joi.string().allow("").max(500),
  twitter: Joi.string().allow("").max(500),
  instagram: Joi.string().allow("").max(500),
  linkedin: Joi.string().allow("").max(500),
  youtube: Joi.string().allow("").max(500),
  playStoreLink: Joi.string().allow("").max(500),
  appStoreLink: Joi.string().allow("").max(500),
  metaTitle: Joi.string().allow("").max(200),
  metaDescription: Joi.string().allow("").max(500),
  metaKeywords: Joi.string().allow("").max(1000),
  keywords: Joi.array().items(Joi.string().max(200)),
  returnDeliveryCommission: Joi.number().min(0),
  deliveryPricingMode: Joi.string().valid("fixed_price", "distance_based"),
  pricingMode: Joi.string().valid("fixed_price", "distance_based"),
  customerBaseDeliveryFee: Joi.number().min(0),
  riderBasePayout: Joi.number().min(0),
  baseDeliveryCharge: Joi.number().min(0),
  baseDistanceCapacityKm: Joi.number().min(0),
  incrementalKmSurcharge: Joi.number().min(0),
  deliveryPartnerRatePerKm: Joi.number().min(0),
  fleetCommissionRatePerKm: Joi.number().min(0),
  fixedDeliveryFee: Joi.number().min(0),
  handlingFeeStrategy: Joi.string().valid(
    "highest_category_fee",
    "sum_of_category_fees",
    "max_single_fee",
    "per_item_fee",
  ),
  codEnabled: Joi.boolean(),
  onlineEnabled: Joi.boolean(),
  lowStockAlertsEnabled: Joi.boolean(),
  productApproval: Joi.object({
    sellerCreateRequiresApproval: Joi.boolean(),
    sellerEditRequiresApproval: Joi.boolean(),
  }).unknown(false),
  categoriesBanner: Joi.object({
    image: Joi.string().allow("").max(2000),
    badgeText: Joi.string().allow("").max(100),
    title: Joi.string().allow("").max(500),
    buttonText: Joi.string().allow("").max(100),
    buttonLink: Joi.string().allow("").max(500),
    isVisible: Joi.boolean(),
  }).unknown(false),
  homeVideoBanner: Joi.object({
    videoUrl: Joi.string().allow("").max(2000),
    isVisible: Joi.boolean(),
  }).unknown(false),
  vendorRegistrationFee: Joi.number().min(0),
  riderRegistrationFee: Joi.number().min(0),
  riderDailySubscriptionFee: Joi.number().min(0),
  riderBaseEarning: Joi.number().min(0),
  userWeeklySubscriptionFee: Joi.number().min(0),
  withdrawalTdsPercent: Joi.number().min(0).max(100),
  withdrawalServiceChargePercent: Joi.number().min(0).max(100),
  withdrawalAdminChargePercent: Joi.number().min(0).max(100),
  withdrawalQuickTransferPercent: Joi.number().min(0).max(100),
  sellerSubscriptionFee: Joi.number().min(0),
  sellerSubscriptionValidityDays: Joi.number().integer().min(1).max(3650),
  posCommissionPercent: Joi.number().min(0).max(100),
  sellerMinWalletBalance: Joi.number().min(0),
  sellerMinWalletRecharge: Joi.number().min(1),
  companyBankDetails: Joi.object({
    accountHolderName: Joi.string().allow("").max(120),
    bankName: Joi.string().allow("").max(120),
    accountNumber: Joi.string().allow("").pattern(/^\d{6,18}$/).messages({ "string.pattern.base": "Company account number must be 6-18 digits" }),
    ifsc: Joi.string().allow("").uppercase().pattern(/^[A-Z]{4}0[A-Z0-9]{6}$/).messages({ "string.pattern.base": "Company IFSC is not valid" }),
    upiId: Joi.string().allow("").pattern(/^[\w.\-]{2,}@[a-zA-Z]{2,}$/).messages({ "string.pattern.base": "Company UPI ID is not valid" }),
    qrImage: Joi.string().allow("").max(2000),
  }).unknown(false),
  walletDepositMinAmount: Joi.number().min(1),
  sellerSettlementEnabled: Joi.boolean(),
  sellerSettlementTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).messages({ "string.pattern.base": "Settlement time must be HH:mm" }),
  sellerSettlementMinAmount: Joi.number().min(1),
}).unknown(false);

/**
 * GET /api/settings (public)
 * Returns current platform settings for frontend (no auth required).
 * For multi-tenant: later use req.tenantId ?? null in query.
 */
export const getPublicSettings = async (req, res) => {
  try {
    const tenantId = req.tenantId ?? null;
    const filter = tenantId
      ? { tenantId }
      : { $or: [{ tenantId: null }, { tenantId: { $exists: false } }] };
    const cacheKey = buildKey("platform", "settings", tenantId ? String(tenantId) : "default");

    let settings = await getOrSet(
      cacheKey,
      async () => {
        const existing = await Setting.findOne(filter)
          .select(
            "appName supportEmail supportPhone address currencySymbol currencyCode timezone logoUrl faviconUrl customerSplashImage deliverySplashImage primaryColor secondaryColor returnDeliveryCommission deliveryPricingMode pricingMode customerBaseDeliveryFee riderBasePayout baseDeliveryCharge baseDistanceCapacityKm incrementalKmSurcharge deliveryPartnerRatePerKm fleetCommissionRatePerKm fixedDeliveryFee handlingFeeStrategy codEnabled onlineEnabled lowStockAlertsEnabled productApproval categoriesBanner homeVideoBanner vendorRegistrationFee riderRegistrationFee riderDailySubscriptionFee riderBaseEarning userWeeklySubscriptionFee withdrawalTdsPercent withdrawalServiceChargePercent withdrawalAdminChargePercent withdrawalQuickTransferPercent sellerSubscriptionFee sellerSubscriptionValidityDays posCommissionPercent sellerMinWalletBalance sellerMinWalletRecharge companyBankDetails walletDepositMinAmount sellerSettlementEnabled sellerSettlementTime sellerSettlementMinAmount createdAt",
          )
          .lean();
        return existing || null;
      },
      getTTL("settings"),
    );

    if (!settings) {
      const created = await Setting.create({ tenantId });
      settings = created.toObject();
      await invalidate("cache:platform:settings:*");
    }

    settings.productApproval = normalizeProductApprovalConfig(settings || {});

    return handleResponse(res, 200, "Settings fetched successfully", settings);
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};

/**
 * PUT /api/settings (admin only)
 * Updates platform settings. Uses upsert. Validates payload with Joi.
 */
export const updateSettings = async (req, res) => {
  try {
    const raw = req.body || {};
    const payload = {};
    for (const key of ALLOWED_KEYS) {
      if (Object.prototype.hasOwnProperty.call(raw, key)) {
        payload[key] = raw[key];
      }
    }

    const { error, value } = updateSettingsSchema.validate(payload, {
      stripUnknown: true,
    });
    if (error) {
      return handleResponse(
        res,
        400,
        error.details.map((d) => d.message).join("; "),
      );
    }
    const tenantId = req.tenantId ?? null;
    const filter = tenantId
      ? { tenantId }
      : { $or: [{ tenantId: null }, { tenantId: { $exists: false } }] };
    const toSet = {};
    for (const [key, v] of Object.entries(value)) {
      if (v === undefined) continue;
      flattenForMongoSet(key, v, toSet);
    }
    if (Object.keys(toSet).length === 0) {
      const current = await Setting.findOne(filter).lean();
      const result = current || {};
      result.productApproval = normalizeProductApprovalConfig(result);
      return handleResponse(res, 200, "Settings unchanged", result);
    }

    const settings = await Setting.findOneAndUpdate(
      filter,
      { $set: toSet },
      { new: true, upsert: true },
    );
    await invalidate("cache:platform:settings:*");

    const result = settings?.toObject?.() || settings || {};
    if (!result.productApproval) {
      result.productApproval = { ...DEFAULT_PRODUCT_APPROVAL_CONFIG };
    } else {
      result.productApproval = normalizeProductApprovalConfig(result);
    }

    return handleResponse(res, 200, "Settings updated successfully", result);
  } catch (err) {
    return handleResponse(res, 500, err.message);
  }
};

/**
 * POST /api/settings/upload (admin only)
 * Uploads logo or favicon image to Cloudinary. Returns the public URL.
 * Request: multipart/form-data with field "image". Optional query ?type=logo|favicon for folder naming.
 */
export const uploadSettingsImage = async (req, res) => {
  try {
    const type = (req.query.type || "logo").toLowerCase();
    const validTypes = ["logo", "favicon", "categoriesbanner", "homevideobanner", "customersplash", "deliverysplash", "companyqr"];
    if (!validTypes.includes(type)) {
      return handleResponse(res, 400, `type must be one of: ${validTypes.join(", ")}`);
    }

    if (req.file) {
      const isVideo = String(req.file.mimetype || "").trim().toLowerCase().startsWith("video/");
      const url = await uploadToCloudinary(req.file.buffer, "settings", {
        mimeType: req.file.mimetype,
        resourceType: isVideo ? "video" : "image",
      });
      await invalidate("cache:platform:settings:*");
      return handleResponse(res, 200, isVideo ? "Video uploaded" : "Image uploaded", { url, type });
    }

    const providedUrl = String(req.body?.url || req.body?.imageUrl || "").trim();
    if (!providedUrl || !/^https?:\/\//i.test(providedUrl)) {
      return handleResponse(res, 400, "A valid image URL is required");
    }

    await invalidate("cache:platform:settings:*");
    return handleResponse(res, 200, "Image URL accepted", { url: providedUrl, type });
  } catch (error) {
    return handleResponse(res, 500, error.message);
  }
};
