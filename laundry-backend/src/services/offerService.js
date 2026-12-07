/**
 * Core Offers & Discounts service:
 * - Customer evaluation, automatic offer selection, and manual validation
 * - Atomic reservation, payment confirmation, failure/expiry release, cancellation reversal
 * - Admin CRUD, analytics, redemption logs, and offer settings
 */
const mongoose = require('mongoose');
const { Offer, OFFER_TYPES, OFFER_TYPE_LABELS } = require('../models/Offer');
const { OfferRedemption } = require('../models/OfferRedemption');
const { OfferAuditLog } = require('../models/OfferAuditLog');
const { PaymentSession } = require('../models/PaymentSession');
const { Order, STAGE } = require('../models/Order');
const { Service, SERVICE_CATEGORIES } = require('../models/Catalog');
const { Shop } = require('../models/Shop');
const { Customer } = require('../models/Customer');
const { getSettings } = require('../models/Settings');
const { moveMoney } = require('./wallet');
const {
  validateOfferPayload,
  checkOfferValidity,
  checkCustomerEligibility,
  evaluateServiceEligibility,
  calculateOfferDiscount,
} = require('./offerValidation');
const { saveFile, removeFile } = require('../utils/files');
const { HttpError, text } = require('../utils/http');
const { TIME_ZONE } = require('../utils/time');

const DEFAULT_RESERVATION_TTL_MINUTES = 15;
let lastSweepAt = 0;

/** Records an entry in the offer audit trail without breaking primary flows if non-critical. */
async function logOfferAudit(entry, { session } = {}) {
  const doc = new OfferAuditLog(entry);
  await doc.save({ session });
}

/** Loads historical customer order & offer-usage stats needed for eligibility checks. */
async function loadCustomerStats(customerId, { session } = {}) {
  const now = new Date();
  const [orders, pendingSessions, activeRedemptions] = await Promise.all([
    Order.find({ customer: customerId, cancelled: false })
      .select('placedAt items')
      .session(session ?? null),
    PaymentSession.countDocuments({
      customer: customerId,
      status: 'pending',
      expiresAt: { $gt: now },
    }).session(session ?? null),
    OfferRedemption.find({
      customer: customerId,
      status: { $in: ['reserved', 'redeemed'] },
    })
      .select('offer')
      .session(session ?? null),
  ]);

  let lastOrderAt = null;
  const bookedServiceIds = new Set();
  const bookedCategories = new Set();
  for (const order of orders) {
    if (!lastOrderAt || order.placedAt > lastOrderAt) lastOrderAt = order.placedAt;
    for (const item of order.items ?? []) {
      if (item.serviceId) bookedServiceIds.add(String(item.serviceId));
      if (item.category) bookedCategories.add(item.serviceType || item.category);
    }
  }

  const redemptionsByOffer = new Map();
  for (const row of activeRedemptions) {
    const key = String(row.offer);
    redemptionsByOffer.set(key, (redemptionsByOffer.get(key) ?? 0) + 1);
  }

  return {
    orderCount: orders.length,
    pendingOrderCount: pendingSessions,
    lastOrderAt,
    bookedServiceIds,
    bookedCategories,
    redemptionsByOffer,
  };
}

/** Formats a concise human-readable scope label for an offer. */
function describeOfferScope(offer, serviceMap = new Map()) {
  if (offer.applyToAllServices) return ['All laundry services'];
  const labels = [];
  for (const cat of offer.applicableCategories ?? []) {
    labels.push(SERVICE_CATEGORIES[cat] || cat);
  }
  for (const sid of [
    ...(offer.applicableServices ?? []),
    ...(offer.applicablePackages ?? []),
    ...(offer.eligibleGarments ?? []),
  ]) {
    const svc = serviceMap.get(String(sid));
    if (svc && !labels.includes(svc.name)) labels.push(svc.name);
  }
  return labels.length ? labels : ['Selected services'];
}

/** Serializes an offer for customer display without exposing admin-only target lists. */
function offerToCustomerView(offer, serviceMap = new Map(), now = new Date()) {
  const discountType = offer.discountType || (offer.type === 'flat' ? 'flat' : 'percent');
  return {
    id: offer.id,
    name: offer.name || offer.code || 'Special Offer',
    code: offer.code || '',
    description: offer.description || '',
    bannerUrl: offer.bannerImageUrl(),
    bannerTheme: offer.bannerTheme || 'blue',
    offerType: offer.offerType || (discountType === 'flat' ? 'flat' : 'percentage'),
    offerTypeLabel: OFFER_TYPE_LABELS[offer.offerType] || 'Discount Offer',
    discountType,
    value: offer.value,
    maxDiscount: offer.maxDiscount ?? null,
    minBookingAmount: offer.minBookingAmount ?? offer.minimum ?? 0,
    minEligibleAmount: offer.minEligibleAmount ?? 0,
    applyToAllServices: Boolean(offer.applyToAllServices),
    applicableCategories: offer.applicableCategories ?? [],
    applicableServiceIds: (offer.applicableServices ?? []).map(String),
    applicablePackageIds: (offer.applicablePackages ?? []).map(String),
    eligibleGarmentIds: (offer.eligibleGarments ?? []).map(String),
    scopeLabels: describeOfferScope(offer, serviceMap),
    serviceRules: offer.serviceRules ?? {},
    quantityConfig: offer.quantityConfig ?? {},
    buyXGetY: offer.buyXGetY ?? {},
    applyToDelivery: Boolean(offer.applyToDelivery),
    applyToPickup: Boolean(offer.applyToPickup),
    autoApply: Boolean(offer.autoApply || offer.offerType === 'automatic'),
    firstOrderOnly: Boolean(offer.usageLimits?.firstOrderOnly || offer.firstOrderOnly),
    validity: {
      startDate: offer.validity?.startDate ?? null,
      endDate: offer.validity?.endDate ?? null,
      startTime: offer.validity?.startTime ?? '',
      endTime: offer.validity?.endTime ?? '',
      daysOfWeek: offer.validity?.daysOfWeek ?? [],
    },
    perCustomerLimit: offer.usageLimits?.perCustomerLimit ?? null,
    effectiveStatus: offer.effectiveStatus(now),
  };
}

/** Evaluates a single offer against a customer and optional basket items. */
function evaluateOfferForCart({ offer, customer, items = [], stats, billing = {}, now = new Date() }) {
  const validity = checkOfferValidity(offer, now);
  if (!validity.ok) {
    return {
      eligible: false,
      reason: validity.reason,
      offerId: offer._id,
      code: offer.code ?? '',
      name: offer.name || offer.code || 'Offer',
      offerType: offer.offerType,
      discount: 0,
      deliveryDiscount: 0,
      pickupDiscount: 0,
      eligibleAmount: 0,
      eligibleItemIds: [],
      eligibleCategories: [],
    };
  }

  const offerUsedCount = stats.redemptionsByOffer.get(String(offer._id)) ?? 0;
  const custCheck = checkCustomerEligibility(offer, customer, { ...stats, offerUsedCount }, now);
  if (!custCheck.ok) {
    return {
      eligible: false,
      reason: custCheck.reason,
      offerId: offer._id,
      code: offer.code ?? '',
      name: offer.name || offer.code || 'Offer',
      offerType: offer.offerType,
      discount: 0,
      deliveryDiscount: 0,
      pickupDiscount: 0,
      eligibleAmount: 0,
      eligibleItemIds: [],
      eligibleCategories: [],
    };
  }

  if (!items || items.length === 0) {
    return {
      eligible: true,
      reason: '',
      offerId: offer._id,
      code: offer.code ?? '',
      name: offer.name || offer.code || 'Offer',
      offerType: offer.offerType,
      discountType: offer.discountType || (offer.type === 'flat' ? 'flat' : 'percent'),
      value: offer.value,
      maxDiscount: offer.maxDiscount ?? null,
      autoApplied: Boolean(offer.autoApply || offer.offerType === 'automatic'),
      priority: offer.priority ?? 0,
      stackable: Boolean(offer.stackable),
      discount: 0,
      deliveryDiscount: 0,
      pickupDiscount: 0,
      eligibleAmount: 0,
      eligibleItemIds: [],
      eligibleCategories: [],
    };
  }

  const serviceEval = evaluateServiceEligibility(offer, items);
  if (!serviceEval.ok) {
    return {
      eligible: false,
      reason: serviceEval.reason,
      shortfall: serviceEval.shortfall ?? 0,
      offerId: offer._id,
      code: offer.code ?? '',
      name: offer.name || offer.code || 'Offer',
      offerType: offer.offerType,
      discount: 0,
      deliveryDiscount: 0,
      pickupDiscount: 0,
      eligibleAmount: serviceEval.eligibleAmount ?? 0,
      eligibleItemIds: serviceEval.eligibleItems.map((i) => String(i.serviceId)),
      eligibleCategories: [...new Set(serviceEval.eligibleItems.map((i) => i.category))],
    };
  }

  const calc = calculateOfferDiscount(offer, serviceEval, billing);
  if (!calc.ok) {
    return {
      eligible: false,
      reason: calc.reason,
      offerId: offer._id,
      code: offer.code ?? '',
      name: offer.name || offer.code || 'Offer',
      offerType: offer.offerType,
      discount: 0,
      deliveryDiscount: 0,
      pickupDiscount: 0,
      eligibleAmount: serviceEval.eligibleAmount,
      eligibleItemIds: serviceEval.eligibleItems.map((i) => String(i.serviceId)),
      eligibleCategories: [...new Set(serviceEval.eligibleItems.map((i) => i.category))],
    };
  }

  return {
    eligible: true,
    reason: '',
    offerId: offer._id,
    code: offer.code ?? '',
    name: offer.name || offer.code || 'Offer',
    offerType: offer.offerType,
    discountType: offer.discountType || (offer.type === 'flat' ? 'flat' : 'percent'),
    value: offer.value,
    maxDiscount: offer.maxDiscount ?? null,
    autoApplied: Boolean(offer.autoApply || offer.offerType === 'automatic'),
    priority: offer.priority ?? 0,
    stackable: Boolean(offer.stackable),
    discount: calc.discount,
    deliveryDiscount: calc.deliveryDiscount,
    pickupDiscount: calc.pickupDiscount,
    eligibleAmount: serviceEval.eligibleAmount,
    eligibleItemIds: serviceEval.eligibleItems.map((i) => String(i.serviceId)),
    eligibleCategories: [...new Set(serviceEval.eligibleItems.map((i) => i.category))],
  };
}

/** Checks if an offer is scoped/relevant to a particular category or serviceId. */
function isOfferRelevantToService(offer, { category, serviceId, servicesById }) {
  if (offer.applyToAllServices) return true;
  if (category && (offer.applicableCategories ?? []).includes(category)) return true;

  const targetIds = new Set([
    ...(offer.applicableServices ?? []).map(String),
    ...(offer.applicablePackages ?? []).map(String),
    ...(offer.eligibleGarments ?? []).map(String),
  ]);

  if (serviceId && targetIds.has(String(serviceId))) return true;
  if (category) {
    for (const sid of targetIds) {
      if (servicesById.get(sid)?.category === category) return true;
    }
  }
  return false;
}

/** Lists all offers for a customer, split into applicable vs non-applicable with reasons. */
async function getAvailableOffersForCustomer({
  customer,
  items = [],
  category = '',
  serviceId = '',
  onlyRelevant = false,
  billing = {},
}) {
  await maybeSweepExpiredReservations();
  const now = new Date();
  const [offers, services, stats, settings] = await Promise.all([
    Offer.find({ status: { $nin: ['archived', 'inactive'] }, active: true }).sort({
      priority: -1,
      createdAt: -1,
    }),
    Service.find().select('name category pricingModel price'),
    loadCustomerStats(customer._id),
    getSettings(),
  ]);

  const serviceMap = new Map(services.map((s) => [s.id, s]));
  const applicable = [];
  const nonApplicable = [];

  for (const offer of offers) {
    if (onlyRelevant && (category || serviceId)) {
      if (!isOfferRelevantToService(offer, { category, serviceId, servicesById: serviceMap })) {
        continue;
      }
    }

    const evaluation = evaluateOfferForCart({ offer, customer, items, stats, billing, now });
    const base = offerToCustomerView(offer, serviceMap, now);
    const enriched = {
      ...base,
      applicable: evaluation.eligible,
      reason: evaluation.reason,
      estimatedDiscount: evaluation.discount,
      deliveryDiscount: evaluation.deliveryDiscount,
      pickupDiscount: evaluation.pickupDiscount,
      eligibleAmount: evaluation.eligibleAmount,
      eligibleItemIds: evaluation.eligibleItemIds,
      shortfall: evaluation.shortfall ?? 0,
      relevantToFilter:
        category || serviceId
          ? isOfferRelevantToService(offer, { category, serviceId, servicesById: serviceMap })
          : true,
    };

    if (evaluation.eligible) applicable.push(enriched);
    else if (settings.offerSettings?.showIneligibleOffers !== false) nonApplicable.push(enriched);
  }

  applicable.sort(
    (a, b) =>
      b.estimatedDiscount - a.estimatedDiscount ||
      (b.autoApply ? 1 : 0) - (a.autoApply ? 1 : 0),
  );

  const bestAutoOffer =
    settings.offerSettings?.autoApplyEnabled !== false
      ? applicable.find((o) => o.autoApply) ?? null
      : null;

  return {
    applicable,
    nonApplicable,
    bestAutoOffer,
    settings: {
      autoApplyEnabled: settings.offerSettings?.autoApplyEnabled !== false,
      allowStacking: Boolean(settings.offerSettings?.allowStacking),
    },
  };
}

/**
 * Resolves the active offer(s) for a basket during quote or checkout.
 * - If `couponCode` is passed: validates that exact code (throws HttpError on failure).
 * - If `couponCode` is omitted and `!removeOffer` and `autoApplyEnabled`: selects best automatic offer.
 * - Enforces single-offer rule by default; allows stacking only if admin enabled `allowStacking`.
 */
async function validateAndResolveOffer({
  customer,
  items,
  couponCode = '',
  removeOffer = false,
  billing = {},
  settings,
  session = null,
}) {
  const now = new Date();
  const normalizedCode = text(couponCode).toUpperCase();
  const stats = await loadCustomerStats(customer._id, { session });
  const offerSettings = settings?.offerSettings ?? {};

  if (normalizedCode) {
    const offer = await Offer.findOne({ code: normalizedCode }).session(session ?? null);
    if (!offer) {
      throw new HttpError(404, `Coupon code "${normalizedCode}" was not found`);
    }
    const evaluation = evaluateOfferForCart({ offer, customer, items, stats, billing, now });
    if (!evaluation.eligible) {
      throw new HttpError(409, evaluation.reason);
    }

    // Optional stacking only when explicitly enabled by admin AND offer allows stacking
    if (
      offerSettings.allowStacking &&
      offer.stackable &&
      offerSettings.autoApplyEnabled !== false &&
      !removeOffer
    ) {
      const autoOffers = await Offer.find({
        _id: { $ne: offer._id },
        active: true,
        status: 'active',
        stackable: true,
        $or: [{ autoApply: true }, { offerType: 'automatic' }],
      }).session(session ?? null);

      const second = autoOffers
        .map((auto) => evaluateOfferForCart({ offer: auto, customer, items, stats, billing, now }))
        .filter((e) => e.eligible && e.discount > 0)
        .sort((a, b) => b.discount - a.discount)[0];

      if (second) {
        const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
        const secondDiscount = Math.min(second.discount, Math.max(0, subtotal - evaluation.discount));
        if (secondDiscount > 0) {
          const appliedOffers = [
            { ...evaluation, autoApplied: false },
            { ...second, discount: secondDiscount, autoApplied: true },
          ];
          return {
            ...evaluation,
            discount: evaluation.discount + secondDiscount,
            deliveryDiscount: evaluation.deliveryDiscount + second.deliveryDiscount,
            pickupDiscount: evaluation.pickupDiscount + second.pickupDiscount,
            appliedOffers,
          };
        }
      }
    }

    return {
      ...evaluation,
      autoApplied: false,
      appliedOffers: [{ ...evaluation, autoApplied: false }],
    };
  }

  if (removeOffer || offerSettings.autoApplyEnabled === false) {
    return null;
  }

  const autoOffers = await Offer.find({
    active: true,
    status: { $in: ['active', 'scheduled'] },
    $or: [{ autoApply: true }, { offerType: 'automatic' }],
  }).session(session ?? null);

  const candidates = autoOffers
    .map((offer) => evaluateOfferForCart({ offer, customer, items, stats, billing, now }))
    .filter((e) => e.eligible && (e.discount > 0 || e.deliveryDiscount > 0 || e.pickupDiscount > 0))
    .sort((a, b) => b.discount - a.discount || (b.priority ?? 0) - (a.priority ?? 0));

  const best = candidates[0] ?? null;
  if (!best) return null;
  return {
    ...best,
    autoApplied: true,
    appliedOffers: [{ ...best, autoApplied: true }],
  };
}

/**
 * Atomically reserves coupon usage inside checkout.
 * Uses Offer.findOneAndUpdate ($expr totalLimit guard) + OfferRedemption partial unique slot index.
 */
async function reserveOfferRedemptions({
  resolvedOffer,
  customer,
  items,
  orderCode = '',
  paymentSessionId = null,
  paymentMethod,
  bill,
  settings,
  session,
}) {
  const appliedList = resolvedOffer?.appliedOffers ?? (resolvedOffer?.offerId ? [resolvedOffer] : []);
  if (!appliedList.length) return [];

  const now = new Date();
  const ttlMinutes = settings?.offerSettings?.reservationTtlMinutes ?? DEFAULT_RESERVATION_TTL_MINUTES;
  const expiresAt = paymentMethod === 'online' ? new Date(now.getTime() + ttlMinutes * 60 * 1000) : null;
  const created = [];

  for (const entry of appliedList) {
    // 1. Atomic check + increment on Offer.usageStats.reservedCount
    const updatedOffer = await Offer.findOneAndUpdate(
      {
        _id: entry.offerId,
        active: true,
        status: { $in: ['active', 'scheduled'] },
        $and: [
          { $or: [{ 'validity.startDate': null }, { 'validity.startDate': { $lte: now } }] },
          { $or: [{ 'validity.endDate': null }, { 'validity.endDate': { $gte: now } }] },
          {
            $or: [
              { 'usageLimits.totalLimit': null },
              {
                $expr: {
                  $lt: [
                    { $add: ['$usageStats.reservedCount', '$usageStats.redeemedCount'] },
                    '$usageLimits.totalLimit',
                  ],
                },
              },
            ],
          },
        ],
      },
      { $inc: { 'usageStats.reservedCount': 1 } },
      { session, returnDocument: 'after' },
    );

    if (!updatedOffer) {
      throw new HttpError(409, `Offer ${entry.code || entry.name} has reached its usage limit or expired`);
    }

    // 2. Enforce per-customer limit via unique active slot number
    let customerSlot;
    const perLimit = updatedOffer.usageLimits?.perCustomerLimit;
    if (perLimit != null && perLimit > 0) {
      const activeRows = await OfferRedemption.find({
        offer: entry.offerId,
        customer: customer._id,
        status: { $in: ['reserved', 'redeemed'] },
      })
        .select('customerSlot')
        .session(session);
      const taken = new Set(activeRows.map((r) => r.customerSlot).filter((n) => typeof n === 'number'));
      for (let s = 1; s <= perLimit; s += 1) {
        if (!taken.has(s)) {
          customerSlot = s;
          break;
        }
      }
      if (customerSlot === undefined) {
        throw new HttpError(409, `You have already reached the usage limit for ${entry.code || entry.name}`);
      }
    }

    const redemption = new OfferRedemption({
      offer: entry.offerId,
      offerCode: entry.code || '',
      offerName: entry.name || entry.code || '',
      offerType: entry.offerType || '',
      customer: customer._id,
      orderCode,
      paymentSession: paymentSessionId,
      customerSlot,
      originalSubtotal: bill.subtotal,
      eligibleAmount: entry.eligibleAmount,
      discountAmount: entry.discount,
      deliveryDiscount: entry.deliveryDiscount ?? 0,
      pickupDiscount: entry.pickupDiscount ?? 0,
      finalPayable: bill.finalPayable ?? bill.total,
      eligibleServiceIds: entry.eligibleItemIds ?? [],
      eligibleCategories: entry.eligibleCategories ?? [],
      status: 'reserved',
      paymentMethod,
      reservedAt: now,
      expiresAt,
    });

    try {
      await redemption.save({ session });
    } catch (err) {
      if (err.code === 11000) {
        throw new HttpError(409, `Offer ${entry.code || entry.name} is already applied or limit reached`);
      }
      throw err;
    }

    await logOfferAudit(
      {
        actorType: 'customer',
        actorId: customer._id,
        actorLabel: customer.name,
        action: 'redemption_reserved',
        offer: entry.offerId,
        offerCode: entry.code || '',
        orderCode,
        details: { discountAmount: entry.discount, paymentMethod },
      },
      { session },
    );

    created.push(redemption);
  }

  return created;
}

/** Confirms reserved redemptions once order placement or online payment verification succeeds. */
async function confirmOfferRedemptions({ redemptionIds = [], orderId, orderCode, session }) {
  if (!redemptionIds.length) return [];
  const now = new Date();
  const confirmed = [];

  for (const id of redemptionIds) {
    const redemption = await OfferRedemption.findOneAndUpdate(
      { _id: id, status: 'reserved' },
      { status: 'redeemed', bookingId: orderId, orderCode, redeemedAt: now, expiresAt: null },
      { session, returnDocument: 'after' },
    );
    if (!redemption) continue;

    await Offer.updateOne(
      { _id: redemption.offer },
      {
        $inc: {
          'usageStats.reservedCount': -1,
          'usageStats.redeemedCount': 1,
          'usageStats.totalDiscountGiven': redemption.discountAmount,
        },
      },
      { session },
    );
    // Clamp reservedCount defensively against legacy inconsistencies
    await Offer.updateOne(
      { _id: redemption.offer, 'usageStats.reservedCount': { $lt: 0 } },
      { $set: { 'usageStats.reservedCount': 0 } },
      { session },
    );

    await logOfferAudit(
      {
        actorType: 'system',
        action: 'redemption_confirmed',
        offer: redemption.offer,
        offerCode: redemption.offerCode,
        orderCode,
        details: { redemptionId: redemption._id, discountAmount: redemption.discountAmount },
      },
      { session },
    );

    confirmed.push(redemption);
  }
  return confirmed;
}

/** Releases reserved redemptions on payment failure, cancellation of checkout, or expiry. */
async function releaseOfferRedemptions({
  redemptionIds = [],
  nextStatus = 'released',
  reason = '',
  session,
}) {
  if (!redemptionIds.length) return [];
  const now = new Date();
  const released = [];

  for (const id of redemptionIds) {
    const redemption = await OfferRedemption.findOneAndUpdate(
      { _id: id, status: 'reserved' },
      { status: nextStatus, releasedAt: now, reversalReason: reason },
      { session, returnDocument: 'after' },
    );
    if (!redemption) continue;

    await Offer.updateOne(
      { _id: redemption.offer, 'usageStats.reservedCount': { $gt: 0 } },
      { $inc: { 'usageStats.reservedCount': -1 } },
      { session },
    );

    await logOfferAudit(
      {
        actorType: 'system',
        action: `redemption_${nextStatus}`,
        offer: redemption.offer,
        offerCode: redemption.offerCode,
        orderCode: redemption.orderCode,
        details: { redemptionId: redemption._id, reason },
      },
      { session },
    );
    released.push(redemption);
  }
  return released;
}

/** Applies the configured reversal policy when an order is cancelled. */
async function handleOrderCancellationOffer({ order, settings, session }) {
  const policy = settings?.offerSettings?.reversalPolicyOnCancel ?? 'before_pickup_only';
  const shouldReverse =
    policy === 'always_restore' ||
    (policy === 'before_pickup_only' && order.stage < STAGE.PICKED_UP);

  if (!shouldReverse) return [];

  const redemptions = await OfferRedemption.find({
    orderCode: order.code,
    status: 'redeemed',
  }).session(session ?? null);

  const reversed = [];
  const now = new Date();
  for (const row of redemptions) {
    const updated = await OfferRedemption.findOneAndUpdate(
      { _id: row._id, status: 'redeemed' },
      { status: 'reversed', reversedAt: now, reversalReason: 'Order cancelled' },
      { session, returnDocument: 'after' },
    );
    if (!updated) continue;

    await Offer.updateOne(
      { _id: updated.offer },
      {
        $inc: {
          'usageStats.redeemedCount': -1,
          'usageStats.totalDiscountGiven': -updated.discountAmount,
        },
      },
      { session },
    );
    await Offer.updateOne(
      { _id: updated.offer, 'usageStats.redeemedCount': { $lt: 0 } },
      { $set: { 'usageStats.redeemedCount': 0 } },
      { session },
    );
    await Offer.updateOne(
      { _id: updated.offer, 'usageStats.totalDiscountGiven': { $lt: 0 } },
      { $set: { 'usageStats.totalDiscountGiven': 0 } },
      { session },
    );

    await logOfferAudit(
      {
        actorType: 'system',
        action: 'redemption_reversed',
        offer: updated.offer,
        offerCode: updated.offerCode,
        orderCode: order.code,
        details: { policy, discountAmount: updated.discountAmount },
      },
      { session },
    );
    reversed.push(updated);
  }
  return reversed;
}

/** Releases expired pending online checkout sessions and any wallet holds on them. */
async function expireStaleReservations() {
  const now = new Date();
  const expiredSessions = await PaymentSession.find({
    status: 'pending',
    expiresAt: { $lte: now },
  })
    .limit(50)
    .select('_id');

  for (const row of expiredSessions) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const ps = await PaymentSession.findOneAndUpdate(
          { _id: row._id, status: 'pending' },
          { status: 'expired', failureReason: 'Checkout session timed out' },
          { session, returnDocument: 'after' },
        );
        if (!ps) return;

        if (ps.redemptionId) {
          await releaseOfferRedemptions({
            redemptionIds: [ps.redemptionId],
            nextStatus: 'expired',
            reason: 'Payment session expired',
            session,
          });
        }
        if (ps.walletDeduction > 0 && !ps.walletRefunded) {
          await moveMoney(
            ps.customer,
            {
              type: 'refund',
              title: 'Checkout expired',
              detail: ps.gatewayOrderId,
              amount: ps.walletDeduction,
            },
            { session },
          );
          await PaymentSession.updateOne({ _id: ps._id }, { walletRefunded: true }, { session });
        }
      });
    } catch (err) {
      console.error('Failed to expire payment session:', err.message);
    } finally {
      await session.endSession();
    }
  }

  // Sweep any orphaned reserved redemptions whose expiresAt passed
  const orphanRedemptions = await OfferRedemption.find({
    status: 'reserved',
    expiresAt: { $ne: null, $lte: now },
  })
    .limit(50)
    .select('_id');

  if (orphanRedemptions.length) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await releaseOfferRedemptions({
          redemptionIds: orphanRedemptions.map((r) => r._id),
          nextStatus: 'expired',
          reason: 'Reservation TTL elapsed',
          session,
        });
      });
    } finally {
      await session.endSession();
    }
  }
}

async function maybeSweepExpiredReservations() {
  const nowMs = Date.now();
  if (nowMs - lastSweepAt < 30_000) return;
  lastSweepAt = nowMs;
  await expireStaleReservations();
}

/** Builds an immutable offer snapshot to embed on the placed Order. */
function buildOrderOfferSnapshot(resolvedOffer, bill, redemption) {
  if (!resolvedOffer) return null;
  return {
    offerId: resolvedOffer.offerId,
    name: resolvedOffer.name || resolvedOffer.code || '',
    code: resolvedOffer.code || '',
    offerType: resolvedOffer.offerType || '',
    discountType: resolvedOffer.discountType || '',
    value: resolvedOffer.value,
    maxDiscount: resolvedOffer.maxDiscount ?? null,
    eligibleAmount: bill.eligibleAmount,
    discountAmount: bill.discount,
    deliveryDiscount: bill.deliveryDiscount ?? 0,
    pickupDiscount: bill.pickupDiscount ?? 0,
    autoApplied: Boolean(resolvedOffer.autoApplied),
    eligibleItemIds: resolvedOffer.eligibleItemIds ?? [],
    redemptionId: redemption?._id ?? null,
    appliedAt: new Date(),
  };
}

/** Admin view serializer for an Offer document. */
function offerToAdminView(offer, serviceMap = new Map(), now = new Date()) {
  const obj = offer.toObject ? offer.toObject() : offer;
  const effStatus =
    typeof offer.effectiveStatus === 'function' ? offer.effectiveStatus(now) : obj.status;

  return {
    id: String(obj._id),
    name: obj.name || obj.code || '',
    code: obj.code || '',
    description: obj.description || '',
    bannerUrl:
      typeof offer.bannerImageUrl === 'function'
        ? offer.bannerImageUrl()
        : obj.bannerImage
          ? `/api/offers/${obj._id}/image`
          : null,
    bannerTheme: obj.bannerTheme || 'blue',
    offerType: obj.offerType || (obj.type === 'flat' ? 'flat' : 'percentage'),
    offerTypeLabel: OFFER_TYPE_LABELS[obj.offerType] || 'Discount',
    discountType: obj.discountType || (obj.type === 'flat' ? 'flat' : 'percent'),
    value: obj.value,
    maxDiscount: obj.maxDiscount ?? null,
    minBookingAmount: obj.minBookingAmount ?? obj.minimum ?? 0,
    minEligibleAmount: obj.minEligibleAmount ?? 0,
    applyToDelivery: Boolean(obj.applyToDelivery),
    applyToPickup: Boolean(obj.applyToPickup),
    autoApply: Boolean(obj.autoApply),
    stackable: Boolean(obj.stackable),
    priority: obj.priority ?? 0,
    applyToAllServices: obj.applyToAllServices !== false,
    applicableServices: (obj.applicableServices ?? []).map(String),
    applicableCategories: obj.applicableCategories ?? [],
    applicablePackages: (obj.applicablePackages ?? []).map(String),
    eligibleGarments: (obj.eligibleGarments ?? []).map(String),
    scopeLabels: describeOfferScope(obj, serviceMap),
    serviceRules: obj.serviceRules ?? {
      minWeightKg: 0,
      minGarmentQty: 0,
      minShoePairs: 0,
      minPackageCount: 0,
    },
    quantityConfig: obj.quantityConfig ?? { minQty: 1, pricingUnit: 'any', tiers: [] },
    buyXGetY: obj.buyXGetY ?? {
      buyQty: 2,
      getQty: 1,
      getDiscountPercent: 100,
      applyTo: 'cheapest_eligible',
      rewardServiceId: null,
      repeatBundles: true,
    },
    validity: obj.validity ?? {
      startDate: null,
      endDate: null,
      startTime: '',
      endTime: '',
      daysOfWeek: [],
    },
    customerEligibility: {
      type: obj.customerEligibility?.type || 'all',
      selectedCustomers: (obj.customerEligibility?.selectedCustomers ?? []).map(String),
      inactiveDays: obj.customerEligibility?.inactiveDays ?? 30,
      missingServiceIds: (obj.customerEligibility?.missingServiceIds ?? []).map(String),
      missingCategories: obj.customerEligibility?.missingCategories ?? [],
      newCustomerDays: obj.customerEligibility?.newCustomerDays ?? 30,
    },
    usageLimits: {
      totalLimit: obj.usageLimits?.totalLimit ?? null,
      perCustomerLimit: obj.usageLimits?.perCustomerLimit ?? null,
      firstOrderOnly: Boolean(obj.usageLimits?.firstOrderOnly || obj.firstOrderOnly),
    },
    usageStats: {
      reservedCount: obj.usageStats?.reservedCount ?? 0,
      redeemedCount: obj.usageStats?.redeemedCount ?? 0,
      totalDiscountGiven: obj.usageStats?.totalDiscountGiven ?? 0,
    },
    status: obj.status || (obj.active ? 'active' : 'inactive'),
    effectiveStatus: effStatus,
    active: Boolean(obj.active),
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}

/** Creates a new Offer from admin form/JSON (supports optional banner image file). */
async function adminCreateOffer({ body, file, admin }) {
  const payload = validateOfferPayload(body);
  let bannerImage = '';
  if (file) {
    if (file.size > 2 * 1024 * 1024) throw new HttpError(413, 'Banner image must be smaller than 2 MB');
    bannerImage = await saveFile(file, 'offers');
  }

  try {
    const offer = await Offer.create({
      ...payload,
      bannerImage,
      createdBy: admin?._id ?? null,
      updatedBy: admin?._id ?? null,
    });
    await logOfferAudit({
      actorType: 'admin',
      actorId: admin?._id,
      actorLabel: admin?.email || 'admin',
      action: 'offer_created',
      offer: offer._id,
      offerCode: offer.code || '',
      details: { name: offer.name, offerType: offer.offerType },
    });
    const services = await Service.find().select('name category pricingModel price');
    const serviceMap = new Map(services.map((s) => [s.id, s]));
    return offerToAdminView(offer, serviceMap);
  } catch (err) {
    await removeFile(bannerImage);
    if (err.code === 11000) throw new HttpError(409, 'This coupon code already exists');
    throw err;
  }
}

/** Updates an existing Offer from admin form/JSON. */
async function adminUpdateOffer({ id, body, file, admin }) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Offer not found');
  const offer = await Offer.findById(id);
  if (!offer) throw new HttpError(404, 'Offer not found');

  const payload = validateOfferPayload(body, { existing: offer });
  const oldImage = offer.bannerImage;
  const removeImg = body?.removeImage === true || body?.removeImage === 'true';
  let newImage = null;
  if (file) {
    if (file.size > 2 * 1024 * 1024) throw new HttpError(413, 'Banner image must be smaller than 2 MB');
    newImage = await saveFile(file, 'offers');
  }

  offer.set({
    ...payload,
    bannerImage: newImage ?? (removeImg ? '' : oldImage),
    updatedBy: admin?._id ?? null,
  });

  try {
    await offer.save();
  } catch (err) {
    await removeFile(newImage);
    if (err.code === 11000) throw new HttpError(409, 'This coupon code already exists');
    throw err;
  }
  if (offer.bannerImage !== oldImage) await removeFile(oldImage);

  await logOfferAudit({
    actorType: 'admin',
    actorId: admin?._id,
    actorLabel: admin?.email || 'admin',
    action: 'offer_updated',
    offer: offer._id,
    offerCode: offer.code || '',
    details: { name: offer.name, status: offer.status },
  });

  const services = await Service.find().select('name category pricingModel price');
  const serviceMap = new Map(services.map((s) => [s.id, s]));
  return offerToAdminView(offer, serviceMap);
}

/** Updates offer status (active / inactive / scheduled / archived). */
async function adminSetOfferStatus({ id, status, active, admin }) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Offer not found');
  const offer = await Offer.findById(id);
  if (!offer) throw new HttpError(404, 'Offer not found');

  const nextStatus = status || (active === true ? 'active' : active === false ? 'inactive' : '');
  if (!['active', 'inactive', 'scheduled', 'expired', 'archived'].includes(nextStatus)) {
    throw new HttpError(400, 'Invalid offer status');
  }

  offer.status = nextStatus;
  offer.active = nextStatus === 'active' || nextStatus === 'scheduled';
  offer.updatedBy = admin?._id ?? null;
  await offer.save();

  await logOfferAudit({
    actorType: 'admin',
    actorId: admin?._id,
    actorLabel: admin?.email || 'admin',
    action: 'offer_status_changed',
    offer: offer._id,
    offerCode: offer.code || '',
    details: { status: nextStatus },
  });

  const services = await Service.find().select('name category pricingModel price');
  const serviceMap = new Map(services.map((s) => [s.id, s]));
  return offerToAdminView(offer, serviceMap);
}

/** Deletes an offer if never used, or archives it to preserve historical redemption integrity. */
async function adminDeleteOffer({ id, admin }) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Offer not found');
  const offer = await Offer.findById(id);
  if (!offer) throw new HttpError(404, 'Offer not found');

  const hasRedemptions = await OfferRedemption.exists({ offer: offer._id });
  if (hasRedemptions) {
    offer.status = 'archived';
    offer.active = false;
    offer.updatedBy = admin?._id ?? null;
    await offer.save();
    await logOfferAudit({
      actorType: 'admin',
      actorId: admin?._id,
      actorLabel: admin?.email || 'admin',
      action: 'offer_archived',
      offer: offer._id,
      offerCode: offer.code || '',
      details: { reason: 'Preserved due to existing redemption history' },
    });
    return { archived: true, deleted: false };
  }

  await offer.deleteOne();
  await removeFile(offer.bannerImage);
  await logOfferAudit({
    actorType: 'admin',
    actorId: admin?._id,
    actorLabel: admin?.email || 'admin',
    action: 'offer_deleted',
    offer: offer._id,
    offerCode: offer.code || '',
  });
  return { archived: false, deleted: true };
}

/** Lists offers with search, status/type/scope filtering, and pagination. */
async function adminListOffers(query = {}) {
  await maybeSweepExpiredReservations();
  const now = new Date();
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const q = text(query.q);
  const statusFilter = text(query.status);
  const typeFilter = text(query.offerType);
  const scopeFilter = text(query.scope);

  const filter = {};
  if (q) {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: regex }, { code: regex }, { description: regex }];
  }
  if (typeFilter && OFFER_TYPES.includes(typeFilter)) {
    filter.offerType = typeFilter;
  }
  if (scopeFilter === 'service_specific') filter.applyToAllServices = false;
  else if (scopeFilter === 'all_services') filter.applyToAllServices = true;

  const [allOffers, services] = await Promise.all([
    Offer.find(filter).sort({ createdAt: -1 }),
    Service.find().sort({ _id: 1 }).select('name category pricingModel price available'),
  ]);
  // Partner shops' items can be targeted too, listed under their service type.
  const shops = await Shop.find({ status: 'approved' }).sort({ name: 1 });
  for (const shop of shops) {
    for (const category of shop.categories.filter((c) => c.type)) {
      for (const item of category.items) {
        services.push({
          id: item.id,
          name: `${shop.name}: ${item.name}`,
          category: category.type,
          pricingModel: item.pricingModel,
          price: item.price,
          available: item.available,
        });
      }
    }
  }
  const serviceMap = new Map(services.map((s) => [s.id, s]));

  let mapped = allOffers.map((o) => offerToAdminView(o, serviceMap, now));
  if (statusFilter && statusFilter !== 'all') {
    mapped = mapped.filter((o) => o.effectiveStatus === statusFilter);
  }

  const total = mapped.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const rows = mapped.slice((page - 1) * limit, page * limit);

  return {
    offers: rows,
    total,
    page,
    limit,
    pages,
    catalog: {
      categories: SERVICE_CATEGORIES,
      services: services.map((s) => ({
        id: s.id,
        name: s.name,
        category: s.category,
        pricingModel: s.pricingModel,
        price: s.price,
        available: s.available,
      })),
    },
    offerTypes: OFFER_TYPE_LABELS,
  };
}

/** Paginated redemption history with filters. */
async function adminListRedemptions(query = {}) {
  await maybeSweepExpiredReservations();
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const status = text(query.status);
  const q = text(query.q);
  const offerId = text(query.offerId);

  const filter = {};
  if (status && status !== 'all') filter.status = status;
  if (offerId && mongoose.isValidObjectId(offerId)) filter.offer = offerId;
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = new Date(`${query.from}T00:00:00+05:30`);
    if (query.to) filter.createdAt.$lte = new Date(`${query.to}T23:59:59+05:30`);
  }
  if (q) {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const matchingCustomers = await Customer.find({ $or: [{ name: regex }, { phone: regex }] }).distinct('_id');
    filter.$or = [
      { offerCode: regex },
      { offerName: regex },
      { orderCode: regex },
      { customer: { $in: matchingCustomers } },
    ];
  }

  const [rows, total] = await Promise.all([
    OfferRedemption.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('customer', 'name phone')
      .populate('offer', 'name code offerType'),
    OfferRedemption.countDocuments(filter),
  ]);

  return {
    redemptions: rows.map((r) => ({
      id: r.id,
      offerId: r.offer?._id ? String(r.offer._id) : String(r.offer),
      offerName: r.offer?.name || r.offerName || r.offerCode || 'Offer',
      offerCode: r.offerCode || r.offer?.code || '',
      offerType: r.offerType || r.offer?.offerType || '',
      customerId: r.customer?._id ? String(r.customer._id) : String(r.customer),
      customerName: r.customer?.name ?? 'Customer',
      customerPhone: r.customer?.phone ?? '',
      orderCode: r.orderCode || 'Pending checkout',
      originalSubtotal: r.originalSubtotal,
      eligibleAmount: r.eligibleAmount,
      discountAmount: r.discountAmount,
      finalPayable: r.finalPayable,
      paymentMethod: r.paymentMethod,
      status: r.status,
      reservedAt: r.reservedAt,
      redeemedAt: r.redeemedAt,
      releasedAt: r.releasedAt,
      reversedAt: r.reversedAt,
      reversalReason: r.reversalReason,
      createdAt: r.createdAt,
    })),
    total,
    page,
    limit,
    pages: Math.max(1, Math.ceil(total / limit)),
  };
}

/** Dashboard summary & service-wise discount analytics. */
async function adminGetOfferAnalytics(query = {}) {
  await maybeSweepExpiredReservations();
  const now = new Date();
  const rangeMatch = {};
  if (query.from || query.to) {
    rangeMatch.createdAt = {};
    if (query.from) rangeMatch.createdAt.$gte = new Date(`${query.from}T00:00:00+05:30`);
    if (query.to) rangeMatch.createdAt.$lte = new Date(`${query.to}T23:59:59+05:30`);
  }

  const [offers, services, redemptions, statusBreakdown, dailyTrend, auditLogs] = await Promise.all([
    Offer.find(),
    Service.find().select('name category price pricingModel'),
    OfferRedemption.find({ status: 'redeemed', ...rangeMatch }),
    OfferRedemption.aggregate([
      { $match: rangeMatch },
      { $group: { _id: '$status', count: { $sum: 1 }, discount: { $sum: '$discountAmount' } } },
    ]),
    OfferRedemption.aggregate([
      { $match: { status: 'redeemed', ...rangeMatch } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$redeemedAt', timezone: TIME_ZONE } },
          redemptions: { $sum: 1 },
          discount: { $sum: '$discountAmount' },
          grossSales: { $sum: '$originalSubtotal' },
        },
      },
      { $sort: { _id: 1 } },
      { $limit: 31 },
    ]),
    OfferAuditLog.find().sort({ createdAt: -1 }).limit(15),
  ]);

  const serviceMap = new Map(services.map((s) => [s.id, s]));
  let activeOffers = 0;
  let scheduledOffers = 0;
  let expiredOffers = 0;
  let inactiveOffers = 0;
  let archivedOffers = 0;

  for (const offer of offers) {
    const eff = offer.effectiveStatus(now);
    if (eff === 'active') activeOffers += 1;
    else if (eff === 'scheduled') scheduledOffers += 1;
    else if (eff === 'expired') expiredOffers += 1;
    else if (eff === 'archived') archivedOffers += 1;
    else inactiveOffers += 1;
  }

  // Aggregate most-used coupons from redeemed rows in range
  const couponMap = new Map();
  const categoryStats = new Map();
  const offerTypeStats = new Map();
  let totalDiscountAmount = 0;
  let totalGrossSales = 0;

  for (const r of redemptions) {
    totalDiscountAmount += r.discountAmount || 0;
    totalGrossSales += r.originalSubtotal || 0;

    const offerKey = String(r.offer);
    const existing = couponMap.get(offerKey) ?? {
      offerId: offerKey,
      code: r.offerCode || 'AUTO',
      name: r.offerName || r.offerCode || 'Automatic Offer',
      offerType: r.offerType || 'percentage',
      redemptions: 0,
      discountAmount: 0,
      grossAmount: 0,
    };
    existing.redemptions += 1;
    existing.discountAmount += r.discountAmount || 0;
    existing.grossAmount += r.originalSubtotal || 0;
    couponMap.set(offerKey, existing);

    const typeKey = r.offerType || 'percentage';
    const typeRow = offerTypeStats.get(typeKey) ?? {
      offerType: typeKey,
      label: OFFER_TYPE_LABELS[typeKey] || typeKey,
      redemptions: 0,
      discountAmount: 0,
    };
    typeRow.redemptions += 1;
    typeRow.discountAmount += r.discountAmount || 0;
    offerTypeStats.set(typeKey, typeRow);

    const cats = (r.eligibleCategories ?? []).length ? r.eligibleCategories : ['all'];
    const share = (r.discountAmount || 0) / cats.length;
    const revShare = (r.eligibleAmount || r.originalSubtotal || 0) / cats.length;
    for (const cat of cats) {
      const cRow = categoryStats.get(cat) ?? {
        category: cat,
        label: cat === 'all' ? 'All services' : SERVICE_CATEGORIES[cat] || cat,
        redemptions: 0,
        discountAmount: 0,
        eligibleRevenue: 0,
      };
      cRow.redemptions += 1;
      cRow.discountAmount = Math.round((cRow.discountAmount + share) * 100) / 100;
      cRow.eligibleRevenue = Math.round((cRow.eligibleRevenue + revShare) * 100) / 100;
      categoryStats.set(cat, cRow);
    }
  }

  // Service-wise analytics directly from orders with offerSnapshot + items
  const orderDateMatch = rangeMatch.createdAt ? { placedAt: rangeMatch.createdAt } : {};
  const discountedOrders = await Order.find({
    cancelled: false,
    discount: { $gt: 0 },
    ...orderDateMatch,
  }).select('items discount offerSnapshot subtotal');

  const serviceStats = new Map();
  for (const order of discountedOrders) {
    const eligibleIds = new Set((order.offerSnapshot?.eligibleItemIds ?? []).map(String));
    const eligibleLines = eligibleIds.size
      ? order.items.filter((i) => eligibleIds.has(String(i.serviceId)))
      : order.items;
    const eligibleSum = eligibleLines.reduce((s, i) => s + (i.amount || 0), 0) || order.subtotal || 1;

    for (const item of eligibleLines) {
      const sid = String(item.serviceId || item.name);
      const svc = serviceMap.get(sid);
      const key = svc ? svc.id : item.name;
      const allocatedDiscount = Math.round(((item.amount || 0) / eligibleSum) * order.discount * 100) / 100;
      const row = serviceStats.get(key) ?? {
        serviceId: svc?.id ?? null,
        name: svc?.name ?? item.name,
        category: item.category || svc?.category || '',
        categoryLabel: item.categoryName || SERVICE_CATEGORIES[item.category || svc?.category] || 'Other',
        orders: 0,
        units: 0,
        grossRevenue: 0,
        discountAmount: 0,
      };
      row.orders += 1;
      row.units += item.qty || 0;
      row.grossRevenue += item.amount || 0;
      row.discountAmount = Math.round((row.discountAmount + allocatedDiscount) * 100) / 100;
      serviceStats.set(key, row);
    }
  }

  const mostUsedCoupons = [...couponMap.values()]
    .sort((a, b) => b.redemptions - a.redemptions || b.discountAmount - a.discountAmount)
    .slice(0, 10);

  return {
    overview: {
      totalOffers: offers.length,
      activeOffers,
      scheduledOffers,
      expiredOffers,
      inactiveOffers,
      archivedOffers,
      totalRedemptions: redemptions.length,
      totalDiscountAmount: Math.round(totalDiscountAmount),
      totalDiscountedOrderRevenue: Math.round(totalGrossSales),
      averageDiscount: redemptions.length ? Math.round(totalDiscountAmount / redemptions.length) : 0,
    },
    mostUsedCoupons,
    serviceAnalytics: [...serviceStats.values()].sort((a, b) => b.discountAmount - a.discountAmount),
    categoryAnalytics: [...categoryStats.values()].sort((a, b) => b.discountAmount - a.discountAmount),
    offerTypeBreakdown: [...offerTypeStats.values()].sort((a, b) => b.redemptions - a.redemptions),
    statusBreakdown,
    dailyTrend,
    recentAuditLogs: auditLogs,
  };
}

module.exports = {
  loadCustomerStats,
  offerToCustomerView,
  offerToAdminView,
  evaluateOfferForCart,
  getAvailableOffersForCustomer,
  validateAndResolveOffer,
  reserveOfferRedemptions,
  confirmOfferRedemptions,
  releaseOfferRedemptions,
  handleOrderCancellationOffer,
  expireStaleReservations,
  buildOrderOfferSnapshot,
  logOfferAudit,
  adminCreateOffer,
  adminUpdateOffer,
  adminSetOfferStatus,
  adminDeleteOffer,
  adminListOffers,
  adminListRedemptions,
  adminGetOfferAnalytics,
};
