/**
 * Offer validation, laundry-specific rule matching and discount calculation.
 * All date/time checks evaluate in Asia/Kolkata (IST, UTC+05:30).
 */
const mongoose = require('mongoose');
const {
  OFFER_TYPES,
  OFFER_STATUSES,
  DISCOUNT_TYPES,
  BANNER_THEMES,
  CUSTOMER_ELIGIBILITY_TYPES,
} = require('../models/Offer');
const { SERVICE_CATEGORIES } = require('../models/Catalog');
const { HttpError, text } = require('../utils/http');

const IST_OFFSET_MS = 330 * 60 * 1000;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const CODE_PATTERN = /^[A-Z0-9_-]{3,24}$/;
const SHOE_MATCH = /\b(shoe|shoes|sneaker|sneakers|footwear|boot|boots|loafers|sandals)\b/i;

function istClock(now = new Date()) {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  return {
    dayOfWeek: shifted.getUTCDay(), // 0 = Sun .. 6 = Sat
    hhmm: `${hh}:${mm}`,
  };
}

function parseOptionalNumber(value, { label, min = 0, max = 1000000, integer = false } = {}) {
  if (value === undefined || value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max || (integer && !Number.isInteger(num))) {
    throw new HttpError(400, `${label} must be ${integer ? 'a whole number ' : ''}between ${min} and ${max}`);
  }
  return num;
}

function parseIdList(value, label) {
  if (!value) return [];
  const arr = Array.isArray(value) ? value : [value];
  const ids = [];
  for (const entry of arr) {
    const raw = typeof entry === 'object' && entry !== null ? entry.id || entry._id : entry;
    const str = String(raw || '').trim();
    if (!str) continue;
    if (!mongoose.isValidObjectId(str)) {
      throw new HttpError(400, `Invalid ${label} ID`);
    }
    if (!ids.includes(str)) ids.push(str);
  }
  return ids;
}

function parseJsonField(val, fallback) {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return fallback;
    }
  }
  return val;
}

function parseBool(val, fallback = false) {
  if (typeof val === 'boolean') return val;
  if (val === 'true' || val === '1' || val === 1) return true;
  if (val === 'false' || val === '0' || val === 0) return false;
  return fallback;
}

/** Validates and normalizes an Admin Offer create/update payload (supports JSON & FormData). */
function validateOfferPayload(rawBody, { partial = false, existing = null } = {}) {
  const body = rawBody ?? {};
  const payload = {};

  const offerType = text(body.offerType || existing?.offerType || 'percentage');
  if (!OFFER_TYPES.includes(offerType)) {
    throw new HttpError(400, 'Choose a valid offer type');
  }
  payload.offerType = offerType;

  const autoApply =
    body.autoApply !== undefined
      ? parseBool(body.autoApply)
      : offerType === 'automatic'
        ? true
        : (existing?.autoApply ?? false);
  payload.autoApply = offerType === 'automatic' ? true : autoApply;

  const name = text(body.name ?? existing?.name ?? '');
  if (!name || name.length > 80) {
    throw new HttpError(400, 'Enter an offer name (1 to 80 characters)');
  }
  payload.name = name;

  const rawCode = body.code !== undefined ? text(body.code).toUpperCase() : existing?.code;
  if (rawCode) {
    if (!CODE_PATTERN.test(rawCode)) {
      throw new HttpError(
        400,
        'Coupon code must be 3–24 uppercase letters, numbers, hyphens, or underscores',
      );
    }
    payload.code = rawCode;
  } else if (!payload.autoApply) {
    throw new HttpError(400, 'Coupon code is required unless the offer is automatic');
  } else {
    payload.code = undefined;
  }

  payload.description = text(body.description ?? existing?.description ?? '').slice(0, 300);

  const bannerTheme = text(body.bannerTheme ?? existing?.bannerTheme ?? 'blue');
  if (!BANNER_THEMES.includes(bannerTheme)) {
    throw new HttpError(400, 'Choose a valid banner theme');
  }
  payload.bannerTheme = bannerTheme;

  // Determine discountType & value
  let discountType = text(
    body.discountType ??
      (body.type ? (body.type === 'flat' ? 'flat' : 'percent') : undefined) ??
      existing?.discountType ??
      (offerType === 'flat' ? 'flat' : offerType === 'buy_x_get_y' ? 'buy_x_get_y' : 'percent'),
  );
  if (offerType === 'buy_x_get_y') discountType = 'buy_x_get_y';
  if (!DISCOUNT_TYPES.includes(discountType)) {
    throw new HttpError(400, 'Choose a valid discount type');
  }
  payload.discountType = discountType;
  payload.type = discountType === 'flat' ? 'flat' : 'percent';

  if (discountType === 'buy_x_get_y') {
    const rawBogo = parseJsonField(body.buyXGetY, existing?.buyXGetY ?? {});
    const buyQty = parseOptionalNumber(rawBogo.buyQty ?? 2, {
      label: 'Buy quantity',
      min: 1,
      max: 99,
      integer: true,
    });
    const getQty = parseOptionalNumber(rawBogo.getQty ?? 1, {
      label: 'Get quantity',
      min: 1,
      max: 99,
      integer: true,
    });
    const getDiscountPercent = parseOptionalNumber(rawBogo.getDiscountPercent ?? 100, {
      label: 'Get item discount %',
      min: 1,
      max: 100,
    });
    const applyTo = ['cheapest_eligible', 'specific_service'].includes(rawBogo.applyTo)
      ? rawBogo.applyTo
      : 'cheapest_eligible';
    const rewardIds = parseIdList(rawBogo.rewardServiceId, 'reward service');
    if (applyTo === 'specific_service' && rewardIds.length !== 1) {
      throw new HttpError(400, 'Select a target reward service for Buy X Get Y');
    }
    payload.buyXGetY = {
      buyQty,
      getQty,
      getDiscountPercent,
      applyTo,
      rewardServiceId: rewardIds[0] ?? null,
      repeatBundles: rawBogo.repeatBundles !== undefined ? parseBool(rawBogo.repeatBundles, true) : true,
    };
    payload.value = getDiscountPercent;
  } else {
    const rawValue = body.value ?? existing?.value;
    const value = parseOptionalNumber(rawValue, {
      label: discountType === 'percent' ? 'Discount percentage' : 'Flat discount amount',
      min: 1,
      max: discountType === 'percent' ? 100 : 100000,
    });
    if (value === null) throw new HttpError(400, 'Enter the discount value');
    payload.value = value;
  }

  // Quantity config
  const rawQtyCfg = parseJsonField(body.quantityConfig, existing?.quantityConfig ?? {});
  const minQty =
    parseOptionalNumber(rawQtyCfg?.minQty ?? 1, {
      label: 'Minimum quantity',
      min: 1,
      max: 500,
      integer: true,
    }) ?? 1;
  const pricingUnit = ['any', 'piece', 'kg', 'pack', 'pair'].includes(rawQtyCfg?.pricingUnit)
    ? rawQtyCfg.pricingUnit
    : 'any';
  const tiers = Array.isArray(rawQtyCfg?.tiers)
    ? rawQtyCfg.tiers
        .map((t) => ({
          minQty: parseOptionalNumber(t.minQty, { label: 'Tier minimum quantity', min: 1, max: 500, integer: true }),
          discountType: t.discountType === 'flat' ? 'flat' : 'percent',
          value: parseOptionalNumber(t.value, {
            label: 'Tier discount',
            min: 1,
            max: t.discountType === 'flat' ? 100000 : 100,
          }),
        }))
        .filter((t) => t.minQty !== null && t.value !== null)
        .sort((a, b) => a.minQty - b.minQty)
    : [];
  payload.quantityConfig = { minQty, pricingUnit, tiers };

  payload.maxDiscount = parseOptionalNumber(
    body.maxDiscount !== undefined ? body.maxDiscount : existing?.maxDiscount,
    { label: 'Maximum discount cap', min: 1, max: 100000 },
  );
  const minBooking =
    parseOptionalNumber(
      body.minBookingAmount ?? body.minimum ?? existing?.minBookingAmount ?? existing?.minimum ?? 0,
      { label: 'Minimum booking amount', min: 0, max: 100000 },
    ) ?? 0;
  payload.minBookingAmount = minBooking;
  payload.minimum = minBooking;
  payload.minEligibleAmount =
    parseOptionalNumber(body.minEligibleAmount ?? existing?.minEligibleAmount ?? 0, {
      label: 'Minimum eligible service amount',
      min: 0,
      max: 100000,
    }) ?? 0;

  payload.applyToDelivery = parseBool(body.applyToDelivery, existing?.applyToDelivery ?? false);
  payload.applyToPickup = parseBool(body.applyToPickup, existing?.applyToPickup ?? false);
  payload.stackable = parseBool(body.stackable, existing?.stackable ?? false);
  payload.priority =
    parseOptionalNumber(body.priority ?? existing?.priority ?? 0, {
      label: 'Priority',
      min: -100,
      max: 1000,
      integer: true,
    }) ?? 0;

  // Service-specific configuration
  payload.applyToAllServices =
    body.applyToAllServices !== undefined
      ? parseBool(body.applyToAllServices, true)
      : (existing?.applyToAllServices ?? (offerType !== 'service_specific' && offerType !== 'package_discount'));

  const applicableCategories = parseJsonField(
    body.applicableCategories,
    existing?.applicableCategories ?? [],
  );
  const cleanCategories = Array.isArray(applicableCategories)
    ? [...new Set(applicableCategories.map((c) => String(c).trim()).filter(Boolean))]
    : [];
  for (const cat of cleanCategories) {
    if (!Object.hasOwn(SERVICE_CATEGORIES, cat)) {
      throw new HttpError(400, `Unknown service category: ${cat}`);
    }
  }
  payload.applicableCategories = cleanCategories;
  payload.applicableServices = parseIdList(
    parseJsonField(body.applicableServices, existing?.applicableServices ?? []),
    'service',
  );
  payload.applicablePackages = parseIdList(
    parseJsonField(body.applicablePackages, existing?.applicablePackages ?? []),
    'package',
  );
  payload.eligibleGarments = parseIdList(
    parseJsonField(body.eligibleGarments, existing?.eligibleGarments ?? []),
    'garment',
  );

  if (
    !payload.applyToAllServices &&
    payload.applicableCategories.length === 0 &&
    payload.applicableServices.length === 0 &&
    payload.applicablePackages.length === 0 &&
    payload.eligibleGarments.length === 0
  ) {
    throw new HttpError(
      400,
      'Select at least one service, category, package, or garment when not applying to all services',
    );
  }

  const rawServiceRules = parseJsonField(body.serviceRules, existing?.serviceRules ?? {});
  payload.serviceRules = {
    minWeightKg:
      parseOptionalNumber(rawServiceRules?.minWeightKg ?? 0, { label: 'Minimum KG', min: 0, max: 500 }) ?? 0,
    minGarmentQty:
      parseOptionalNumber(rawServiceRules?.minGarmentQty ?? 0, {
        label: 'Minimum garment quantity',
        min: 0,
        max: 500,
        integer: true,
      }) ?? 0,
    minShoePairs:
      parseOptionalNumber(rawServiceRules?.minShoePairs ?? 0, {
        label: 'Minimum shoe pairs',
        min: 0,
        max: 100,
        integer: true,
      }) ?? 0,
    minPackageCount:
      parseOptionalNumber(rawServiceRules?.minPackageCount ?? 0, {
        label: 'Minimum package count',
        min: 0,
        max: 100,
        integer: true,
      }) ?? 0,
  };

  // Validity rules
  const rawValidity = parseJsonField(body.validity, existing?.validity ?? {});
  const parseDate = (val, label, endOfDay = false) => {
    if (!val) return null;
    const str = String(val).trim();
    // If bare YYYY-MM-DD, anchor to IST start/end of day.
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(str)
      ? `${str}T${endOfDay ? '23:59:59' : '00:00:00'}+05:30`
      : str;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) throw new HttpError(400, `Invalid ${label}`);
    return d;
  };
  const startDate = parseDate(rawValidity?.startDate, 'start date', false);
  const endDate = parseDate(rawValidity?.endDate, 'end date', true);
  if (startDate && endDate && startDate > endDate) {
    throw new HttpError(400, 'Start date must be on or before end date');
  }
  const startTime = text(rawValidity?.startTime ?? '');
  const endTime = text(rawValidity?.endTime ?? '');
  if (startTime && !TIME_PATTERN.test(startTime)) throw new HttpError(400, 'Start time must be HH:MM');
  if (endTime && !TIME_PATTERN.test(endTime)) throw new HttpError(400, 'End time must be HH:MM');
  if ((startTime && !endTime) || (!startTime && endTime)) {
    throw new HttpError(400, 'Provide both start time and end time, or leave both blank');
  }
  const rawDays = Array.isArray(rawValidity?.daysOfWeek) ? rawValidity.daysOfWeek : [];
  const daysOfWeek = [...new Set(rawDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];

  payload.validity = { startDate, endDate, startTime, endTime, daysOfWeek };

  // Customer eligibility
  const rawElig = parseJsonField(body.customerEligibility, existing?.customerEligibility ?? {});
  const eligType = text(rawElig?.type || 'all');
  if (!CUSTOMER_ELIGIBILITY_TYPES.includes(eligType)) {
    throw new HttpError(400, 'Choose a valid customer eligibility option');
  }
  const selectedCustomers =
    eligType === 'selected' ? parseIdList(rawElig?.selectedCustomers, 'customer') : [];
  if (eligType === 'selected' && selectedCustomers.length === 0) {
    throw new HttpError(400, 'Select at least one eligible customer');
  }
  const missingServiceIds =
    eligType === 'missing_service' ? parseIdList(rawElig?.missingServiceIds, 'service') : [];
  const missingCategories =
    eligType === 'missing_service' && Array.isArray(rawElig?.missingCategories)
      ? rawElig.missingCategories.filter((c) => Object.hasOwn(SERVICE_CATEGORIES, c))
      : [];
  if (eligType === 'missing_service' && missingServiceIds.length === 0 && missingCategories.length === 0) {
    throw new HttpError(400, 'Select at least one service or category the customer has not booked yet');
  }
  payload.customerEligibility = {
    type: eligType,
    selectedCustomers,
    inactiveDays:
      parseOptionalNumber(rawElig?.inactiveDays ?? 30, {
        label: 'Inactive days',
        min: 1,
        max: 3650,
        integer: true,
      }) ?? 30,
    missingServiceIds,
    missingCategories,
    newCustomerDays:
      parseOptionalNumber(rawElig?.newCustomerDays ?? 30, {
        label: 'New customer days',
        min: 0,
        max: 365,
        integer: true,
      }) ?? 30,
  };

  // Usage limits
  const rawLimits = parseJsonField(body.usageLimits, existing?.usageLimits ?? {});
  const totalLimit = parseOptionalNumber(rawLimits?.totalLimit, {
    label: 'Total redemption limit',
    min: 1,
    max: 10000000,
    integer: true,
  });
  const perCustomerLimit = parseOptionalNumber(rawLimits?.perCustomerLimit, {
    label: 'Per-customer usage limit',
    min: 1,
    max: 10000,
    integer: true,
  });
  const firstOrderOnly =
    offerType === 'first_booking' ||
    parseBool(rawLimits?.firstOrderOnly ?? body.firstOrderOnly, existing?.firstOrderOnly ?? false);

  payload.usageLimits = { totalLimit, perCustomerLimit, firstOrderOnly };
  payload.firstOrderOnly = firstOrderOnly;

  // Status
  const status = text(body.status ?? existing?.status ?? 'active');
  if (!OFFER_STATUSES.includes(status)) {
    throw new HttpError(400, 'Choose a valid offer status');
  }
  payload.status = status;
  payload.active = status === 'active' || status === 'scheduled';

  if (partial) {
    // Strip undefined keys only if needed; for PUT we return full normalized payload.
  }

  return payload;
}

/** Validates active status and date/time/day window in IST. */
function checkOfferValidity(offer, now = new Date()) {
  if (offer.status === 'archived') {
    return { ok: false, reason: 'This offer is no longer available' };
  }
  if (offer.status === 'inactive' || !offer.active) {
    return { ok: false, reason: 'This offer is currently paused' };
  }
  const { startDate, endDate, startTime, endTime, daysOfWeek } = offer.validity ?? {};
  if (startDate && now < new Date(startDate)) {
    return { ok: false, reason: 'This offer has not started yet' };
  }
  if (endDate && now > new Date(endDate)) {
    return { ok: false, reason: 'This offer has expired' };
  }
  const { dayOfWeek, hhmm } = istClock(now);
  if (Array.isArray(daysOfWeek) && daysOfWeek.length > 0 && !daysOfWeek.includes(dayOfWeek)) {
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const labels = daysOfWeek.map((d) => dayNames[d]).join(', ');
    return { ok: false, reason: `Valid only on ${labels}` };
  }
  if (startTime && endTime) {
    const inside =
      startTime <= endTime
        ? hhmm >= startTime && hhmm <= endTime
        : hhmm >= startTime || hhmm <= endTime;
    if (!inside) {
      return { ok: false, reason: `Valid only between ${startTime} and ${endTime}` };
    }
  }
  return { ok: true };
}

/**
 * Validates customer eligibility & usage restrictions.
 * `stats` = { orderCount, lastOrderAt, bookedServiceIds, bookedCategories, offerUsedCount, pendingOrderCount }
 */
function checkCustomerEligibility(offer, customer, stats, now = new Date()) {
  const limits = offer.usageLimits ?? {};
  const firstOrderOnly = Boolean(limits.firstOrderOnly || offer.firstOrderOnly || offer.offerType === 'first_booking');

  if (firstOrderOnly && (stats.orderCount > 0 || stats.pendingOrderCount > 0)) {
    return { ok: false, reason: 'Valid on your first booking only' };
  }

  if (limits.totalLimit != null) {
    const usedTotal = (offer.usageStats?.reservedCount ?? 0) + (offer.usageStats?.redeemedCount ?? 0);
    if (usedTotal >= limits.totalLimit) {
      return { ok: false, reason: 'This offer has reached its maximum redemption limit' };
    }
  }

  if (limits.perCustomerLimit != null && stats.offerUsedCount >= limits.perCustomerLimit) {
    return {
      ok: false,
      reason:
        limits.perCustomerLimit === 1
          ? 'You have already used this offer'
          : `You have reached the ${limits.perCustomerLimit}-time usage limit for this offer`,
    };
  }

  const elig = offer.customerEligibility ?? { type: 'all' };
  switch (elig.type) {
    case 'new': {
      if (stats.orderCount > 0 || stats.pendingOrderCount > 0) {
        return { ok: false, reason: 'Available for new customers only' };
      }
      if (elig.newCustomerDays > 0 && customer?.joinedAt) {
        const ageDays = (now.getTime() - new Date(customer.joinedAt).getTime()) / (24 * 60 * 60 * 1000);
        if (ageDays > elig.newCustomerDays) {
          return { ok: false, reason: `Welcome offer valid within ${elig.newCustomerDays} days of joining` };
        }
      }
      break;
    }
    case 'existing': {
      if (stats.orderCount < 1) {
        return { ok: false, reason: 'Available for returning customers only' };
      }
      break;
    }
    case 'selected': {
      const allowedIds = new Set((elig.selectedCustomers ?? []).map(String));
      if (!allowedIds.has(String(customer._id))) {
        return { ok: false, reason: 'This exclusive offer is not available for your account' };
      }
      break;
    }
    case 'inactive_recent': {
      const days = elig.inactiveDays || 30;
      const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
      if (stats.lastOrderAt && new Date(stats.lastOrderAt) >= cutoff) {
        return { ok: false, reason: `Available for customers who have not booked in the last ${days} days` };
      }
      break;
    }
    case 'missing_service': {
      const targetIds = new Set((elig.missingServiceIds ?? []).map(String));
      const targetCats = new Set(elig.missingCategories ?? []);
      const bookedIds = stats.bookedServiceIds ?? new Set();
      const bookedCats = stats.bookedCategories ?? new Set();
      const alreadyBookedService = [...targetIds].some((id) => bookedIds.has(id));
      const alreadyBookedCat = [...targetCats].some((cat) => bookedCats.has(cat));
      if (alreadyBookedService || alreadyBookedCat) {
        return { ok: false, reason: 'Valid only if you have not tried the featured service yet' };
      }
      break;
    }
    case 'all':
    default:
      break;
  }

  return { ok: true };
}

/** Identifies which basket lines match the offer's service/category/package/garment scope. */
function evaluateServiceEligibility(offer, items) {
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  const serviceSet = new Set((offer.applicableServices ?? []).map(String));
  const packageSet = new Set((offer.applicablePackages ?? []).map(String));
  const garmentSet = new Set((offer.eligibleGarments ?? []).map(String));
  const categorySet = new Set(offer.applicableCategories ?? []);

  const isAll = Boolean(offer.applyToAllServices);
  const eligibleItems = isAll
    ? items
    : items.filter((item) => {
        const sid = String(item.serviceId);
        if (serviceSet.has(sid)) return true;
        if (categorySet.has(item.serviceType || item.category)) return true;
        if (item.unit === 'pack' && packageSet.has(sid)) return true;
        if (item.unit === 'piece' && garmentSet.has(sid)) return true;
        // Also allow direct match if admin picked a package/garment ID regardless of unit label
        if (packageSet.has(sid) || garmentSet.has(sid)) return true;
        return false;
      });

  if (eligibleItems.length === 0) {
    const catLabels = [...categorySet].map((c) => SERVICE_CATEGORIES[c] || c);
    return {
      ok: false,
      eligibleItems: [],
      eligibleAmount: 0,
      subtotal,
      reason: catLabels.length
        ? `Applicable only on ${catLabels.join(', ')}`
        : 'None of the selected items qualify for this offer',
    };
  }

  const eligibleAmount = eligibleItems.reduce((sum, item) => sum + item.amount, 0);
  const eligibleQty = eligibleItems.reduce((sum, item) => sum + item.qty, 0);
  const eligibleKg = eligibleItems.filter((i) => i.unit === 'kg').reduce((sum, i) => sum + i.qty, 0);
  const eligibleGarmentQty = eligibleItems
    .filter((i) => i.unit === 'piece')
    .reduce((sum, i) => sum + i.qty, 0);
  const eligiblePackQty = eligibleItems
    .filter((i) => i.unit === 'pack')
    .reduce((sum, i) => sum + i.qty, 0);
  const shoeMatches = eligibleItems.filter((i) => SHOE_MATCH.test(i.name || '') || SHOE_MATCH.test(i.category || ''));
  const eligibleShoePairs = (shoeMatches.length ? shoeMatches : eligibleItems.filter((i) => i.unit === 'piece')).reduce(
    (sum, i) => sum + i.qty,
    0,
  );

  // Order-level minimum booking amount
  const minBooking = offer.minBookingAmount ?? offer.minimum ?? 0;
  if (minBooking > 0 && subtotal < minBooking) {
    const short = minBooking - subtotal;
    return {
      ok: false,
      eligibleItems,
      eligibleAmount,
      subtotal,
      shortfall: short,
      reason: `Minimum order of ₹${minBooking} required (add ₹${short} more)`,
    };
  }

  // Service-level minimum eligible amount
  const minEligible = offer.minEligibleAmount ?? 0;
  if (minEligible > 0 && eligibleAmount < minEligible) {
    const short = minEligible - eligibleAmount;
    return {
      ok: false,
      eligibleItems,
      eligibleAmount,
      subtotal,
      shortfall: short,
      reason: `Add ₹${short} more in eligible services (min ₹${minEligible})`,
    };
  }

  // Laundry-specific unit minimums
  const rules = offer.serviceRules ?? {};
  if (rules.minWeightKg > 0 && eligibleKg < rules.minWeightKg) {
    return {
      ok: false,
      eligibleItems,
      eligibleAmount,
      subtotal,
      reason: `Minimum ${rules.minWeightKg} kg of eligible laundry required`,
    };
  }
  if (rules.minGarmentQty > 0 && eligibleGarmentQty < rules.minGarmentQty) {
    return {
      ok: false,
      eligibleItems,
      eligibleAmount,
      subtotal,
      reason: `Minimum ${rules.minGarmentQty} eligible garments required`,
    };
  }
  if (rules.minShoePairs > 0 && eligibleShoePairs < rules.minShoePairs) {
    return {
      ok: false,
      eligibleItems,
      eligibleAmount,
      subtotal,
      reason: `Minimum ${rules.minShoePairs} pairs required for shoe care offer`,
    };
  }
  if (rules.minPackageCount > 0 && eligiblePackQty < rules.minPackageCount) {
    return {
      ok: false,
      eligibleItems,
      eligibleAmount,
      subtotal,
      reason: `Minimum ${rules.minPackageCount} package(s) required`,
    };
  }

  return {
    ok: true,
    eligibleItems,
    eligibleAmount,
    eligibleQty,
    eligibleKg,
    eligibleGarmentQty,
    eligiblePackQty,
    eligibleShoePairs,
    subtotal,
  };
}

/** Computes discount on eligible items (and optional delivery/pickup if offer explicitly permits). */
function calculateOfferDiscount(offer, serviceEval, billing = {}) {
  const { eligibleItems, eligibleAmount } = serviceEval;
  let rawDiscount = 0;

  if (offer.offerType === 'quantity_based') {
    const qCfg = offer.quantityConfig ?? {};
    const unitQty =
      qCfg.pricingUnit === 'kg'
        ? serviceEval.eligibleKg
        : qCfg.pricingUnit === 'piece'
          ? serviceEval.eligibleGarmentQty
          : qCfg.pricingUnit === 'pack'
            ? serviceEval.eligiblePackQty
            : qCfg.pricingUnit === 'pair'
              ? serviceEval.eligibleShoePairs
              : serviceEval.eligibleQty;

    const tiers = [...(qCfg.tiers ?? [])].sort((a, b) => b.minQty - a.minQty);
    const matchedTier = tiers.find((t) => unitQty >= t.minQty);
    if (tiers.length > 0) {
      if (!matchedTier) {
        const lowest = [...tiers].sort((a, b) => a.minQty - b.minQty)[0];
        return {
          ok: false,
          discount: 0,
          deliveryDiscount: 0,
          pickupDiscount: 0,
          reason: `Add at least ${lowest.minQty} eligible unit(s) to unlock this quantity offer`,
        };
      }
      rawDiscount =
        matchedTier.discountType === 'percent'
          ? Math.floor((eligibleAmount * matchedTier.value) / 100)
          : matchedTier.value;
    } else {
      const reqQty = qCfg.minQty || 1;
      if (unitQty < reqQty) {
        return {
          ok: false,
          discount: 0,
          deliveryDiscount: 0,
          pickupDiscount: 0,
          reason: `Add ${reqQty - unitQty} more eligible unit(s) (minimum ${reqQty})`,
        };
      }
      rawDiscount =
        offer.discountType === 'percent'
          ? Math.floor((eligibleAmount * offer.value) / 100)
          : offer.value;
    }
  } else if (offer.offerType === 'buy_x_get_y' || offer.discountType === 'buy_x_get_y') {
    const bogo = offer.buyXGetY ?? { buyQty: 2, getQty: 1, getDiscountPercent: 100, repeatBundles: true };
    const buyQty = Math.max(1, Number(bogo.buyQty || 1));
    const getQty = Math.max(1, Number(bogo.getQty || 1));
    const pct = Math.min(100, Math.max(1, Number(bogo.getDiscountPercent ?? 100)));

    if (bogo.applyTo === 'specific_service' && bogo.rewardServiceId) {
      const rewardId = String(bogo.rewardServiceId);
      const rewardLine = eligibleItems.find((i) => String(i.serviceId) === rewardId);
      const buyUnits = eligibleItems
        .filter((i) => String(i.serviceId) !== rewardId)
        .reduce((s, i) => s + i.qty, 0);
      const totalMatching = rewardLine ? buyUnits + rewardLine.qty : buyUnits;
      if (!rewardLine || totalMatching < buyQty + 1) {
        return {
          ok: false,
          discount: 0,
          deliveryDiscount: 0,
          pickupDiscount: 0,
          reason: `Buy ${buyQty} eligible item(s) and add the reward service to get ${getQty} at ${pct}% off`,
        };
      }
      const maxBundles = bogo.repeatBundles !== false ? Math.floor(buyUnits / buyQty) || 1 : 1;
      const freeUnits = Math.min(rewardLine.qty, maxBundles * getQty);
      rawDiscount = Math.floor((freeUnits * rewardLine.price * pct) / 100);
    } else {
      const unitPrices = [];
      for (const item of eligibleItems) {
        for (let k = 0; k < item.qty; k += 1) unitPrices.push(item.price);
      }
      const bundleSize = buyQty + getQty;
      if (unitPrices.length < bundleSize) {
        const needed = bundleSize - unitPrices.length;
        return {
          ok: false,
          discount: 0,
          deliveryDiscount: 0,
          pickupDiscount: 0,
          reason: `Add ${needed} more eligible item(s) for Buy ${buyQty} Get ${getQty}`,
        };
      }
      unitPrices.sort((a, b) => a - b); // Cheapest eligible units are discounted first
      const bundles = bogo.repeatBundles !== false ? Math.floor(unitPrices.length / bundleSize) : 1;
      const freeCount = bundles * getQty;
      const freeSum = unitPrices.slice(0, freeCount).reduce((s, p) => s + p, 0);
      rawDiscount = Math.floor((freeSum * pct) / 100);
    }
  } else {
    const mode = offer.discountType || (offer.type === 'flat' ? 'flat' : 'percent');
    rawDiscount =
      mode === 'flat' ? offer.value : Math.floor((eligibleAmount * offer.value) / 100);
  }

  if (offer.maxDiscount != null && offer.maxDiscount > 0) {
    rawDiscount = Math.min(rawDiscount, offer.maxDiscount);
  }
  const discount = Math.max(0, Math.min(Math.round(rawDiscount), eligibleAmount));

  // Delivery and pickup charges are NEVER discounted unless explicitly allowed by the offer.
  let deliveryDiscount = 0;
  let pickupDiscount = 0;
  if (offer.applyToDelivery && (billing.deliveryFee ?? 0) > 0) {
    deliveryDiscount = Math.min(billing.deliveryFee, offer.discountType === 'flat' ? offer.value : Math.floor((billing.deliveryFee * offer.value) / 100));
  }
  if (offer.applyToPickup && (billing.pickupFee ?? 0) > 0) {
    pickupDiscount = Math.min(billing.pickupFee, offer.discountType === 'flat' ? offer.value : Math.floor((billing.pickupFee * offer.value) / 100));
  }

  if (discount <= 0 && deliveryDiscount <= 0 && pickupDiscount <= 0) {
    return {
      ok: false,
      discount: 0,
      deliveryDiscount: 0,
      pickupDiscount: 0,
      reason: 'Discount amount is ₹0 for this basket',
    };
  }

  return { ok: true, discount, deliveryDiscount, pickupDiscount };
}

module.exports = {
  istClock,
  validateOfferPayload,
  checkOfferValidity,
  checkCustomerEligibility,
  evaluateServiceEligibility,
  calculateOfferDiscount,
  SHOE_MATCH,
};
