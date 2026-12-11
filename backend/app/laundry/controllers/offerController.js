/**
 * Controllers for Admin & Customer Offers & Discounts APIs and Offer Banner images.
 */
import mongoose from 'mongoose';
import { Offer, OFFER_TYPE_LABELS } from '../models/Offer.js';
import { OfferRedemption } from '../models/OfferRedemption.js';
import { Service, SERVICE_CATEGORIES } from '../models/Catalog.js';
import { getSettings } from '../models/Settings.js';
import * as offerService from '../services/offerService.js';
import { readItems, quote, findAddress } from '../services/checkout.js';
import { activeZones, placeIn, rulesFor } from '../services/zones.js';
import { openShop } from '../services/shops.js';
import { uploadRoot } from '../utils/files.js';
import { toCsv } from '../utils/csv.js';
import { requireId } from '../utils/query.js';
import { HttpError, text } from '../utils/http.js';

/* ---------------- Admin Controllers ---------------- */

async function listOffers(req, res) {
  const data = await offerService.adminListOffers(req.query);
  res.json(data);
}

async function getOffer(req, res) {
  const id = requireId(req.params.id, 'Offer');
  const [offer, services] = await Promise.all([
    Offer.findById(id),
    Service.find().select('name category pricingModel price'),
  ]);
  if (!offer) throw new HttpError(404, 'Offer not found');
  const serviceMap = new Map(services.map((s) => [s.id, s]));
  res.json({
    offer: offerService.offerToAdminView(offer, serviceMap),
    offerTypes: OFFER_TYPE_LABELS,
    categories: SERVICE_CATEGORIES,
  });
}

async function createOffer(req, res) {
  const offer = await offerService.adminCreateOffer({
    body: req.body,
    file: req.file,
    admin: req.admin,
  });
  res.status(201).json({ offer });
}

async function updateOffer(req, res) {
  const offer = await offerService.adminUpdateOffer({
    id: req.params.id,
    body: req.body,
    file: req.file,
    admin: req.admin,
  });
  res.json({ offer });
}

async function updateOfferStatus(req, res) {
  const offer = await offerService.adminSetOfferStatus({
    id: req.params.id,
    status: text(req.body?.status),
    active: req.body?.active,
    admin: req.admin,
  });
  res.json({ offer });
}

async function deleteOffer(req, res) {
  const outcome = await offerService.adminDeleteOffer({
    id: req.params.id,
    admin: req.admin,
  });
  res.json(outcome);
}

async function listRedemptions(req, res) {
  const data = await offerService.adminListRedemptions(req.query);
  res.json(data);
}

async function getAnalytics(req, res) {
  const data = await offerService.adminGetOfferAnalytics(req.query);
  res.json(data);
}

async function exportAnalyticsCsv(req, res) {
  const data = await offerService.adminListRedemptions({
    ...req.query,
    page: 1,
    limit: 500,
  });
  const rows = [
    ['Date', 'Order Code', 'Customer', 'Phone', 'Offer Name', 'Coupon Code', 'Type', 'Subtotal', 'Eligible Amount', 'Discount', 'Final Payable', 'Payment', 'Status'],
    ...data.redemptions.map((r) => [
      r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : '',
      r.orderCode,
      r.customerName,
      r.customerPhone,
      r.offerName,
      r.offerCode || 'AUTO',
      r.offerType,
      r.originalSubtotal,
      r.eligibleAmount,
      r.discountAmount,
      r.finalPayable,
      r.paymentMethod,
      r.status,
    ]),
  ];
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="freshfold-offers-redemptions.csv"',
    'Cache-Control': 'private, no-store',
  });
  res.send(toCsv(rows));
}

async function getOfferSettings(_req, res) {
  const settings = await getSettings();
  res.json({ offerSettings: settings.offerSettings });
}

async function updateOfferSettings(req, res) {
  const body = req.body ?? {};
  const settings = await getSettings();
  const current = settings.offerSettings?.toObject?.() ?? settings.offerSettings ?? {};

  const policy = text(body.reversalPolicyOnCancel || current.reversalPolicyOnCancel || 'before_pickup_only');
  if (!['before_pickup_only', 'always_restore', 'never_restore'].includes(policy)) {
    throw new HttpError(400, 'Choose a valid cancellation reversal policy');
  }
  const ttl = Number(body.reservationTtlMinutes ?? current.reservationTtlMinutes ?? 15);
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 120) {
    throw new HttpError(400, 'Reservation timeout must be between 1 and 120 minutes');
  }
  const maxWalletPct = Number(body.maxWalletUsagePercent ?? current.maxWalletUsagePercent ?? 100);
  if (!Number.isFinite(maxWalletPct) || maxWalletPct < 0 || maxWalletPct > 100) {
    throw new HttpError(400, 'Max wallet usage percentage must be between 0 and 100');
  }
  const maxStacked = Number(body.maxStackedOffers ?? current.maxStackedOffers ?? 2);
  if (!Number.isInteger(maxStacked) || maxStacked < 1 || maxStacked > 5) {
    throw new HttpError(400, 'Max stacked offers must be between 1 and 5');
  }

  settings.offerSettings = {
    autoApplyEnabled: body.autoApplyEnabled !== undefined ? Boolean(body.autoApplyEnabled) : Boolean(current.autoApplyEnabled ?? true),
    allowStacking: body.allowStacking !== undefined ? Boolean(body.allowStacking) : Boolean(current.allowStacking ?? false),
    maxStackedOffers: maxStacked,
    reversalPolicyOnCancel: policy,
    restoreOnRefund: body.restoreOnRefund !== undefined ? Boolean(body.restoreOnRefund) : Boolean(current.restoreOnRefund ?? false),
    reservationTtlMinutes: ttl,
    walletCombinableWithOffers:
      body.walletCombinableWithOffers !== undefined
        ? Boolean(body.walletCombinableWithOffers)
        : Boolean(current.walletCombinableWithOffers ?? true),
    maxWalletUsagePercent: maxWalletPct,
    showIneligibleOffers:
      body.showIneligibleOffers !== undefined
        ? Boolean(body.showIneligibleOffers)
        : Boolean(current.showIneligibleOffers ?? true),
  };
  await settings.save();

  await offerService.logOfferAudit({
    actorType: 'admin',
    actorId: req.admin?._id,
    actorLabel: req.admin?.email || 'admin',
    action: 'settings_updated',
    details: settings.offerSettings,
  });

  res.json({ offerSettings: settings.offerSettings });
}

/* ---------------- Customer Controllers ---------------- */

async function getOfferImage(req, res, next) {
  const offer = await Offer.findById(requireId(req.params.id, 'Offer'));
  if (!offer?.bannerImage) throw new HttpError(404, 'Offer banner image not found');
  res.sendFile(
    offer.bannerImage,
    {
      root: uploadRoot(),
      dotfiles: 'deny',
      maxAge: '7d',
      headers: { 'X-Content-Type-Options': 'nosniff' },
    },
    (err) => {
      if (err && !res.headersSent) next(new HttpError(404, 'Offer banner image not found'));
    },
  );
}

async function getAvailableOffers(req, res) {
  const category = text(req.query.category);
  const serviceId = text(req.query.serviceId);
  const onlyRelevant = req.query.onlyRelevant === 'true' || req.query.onlyRelevant === '1';

  let items = [];
  if (req.query.items) {
    try {
      const parsed = typeof req.query.items === 'string' ? JSON.parse(req.query.items) : req.query.items;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const shop = text(req.query.shopId) ? await openShop(text(req.query.shopId)) : null;
        items = await readItems(parsed, { shop });
      }
    } catch {
      throw new HttpError(400, 'Invalid basket items filter');
    }
  }

  let billing = {};
  if (req.query.addressId && mongoose.isValidObjectId(req.query.addressId)) {
    const address = findAddress(req.customer, req.query.addressId);
    if (address) {
      const [settings, zones] = await Promise.all([getSettings(), activeZones()]);
      const { zone } = placeIn(zones, address.location);
      billing = rulesFor(settings, zone).billing;
    }
  } else {
    const settings = await getSettings();
    billing = settings.toObject().billing;
  }

  const data = await offerService.getAvailableOffersForCustomer({
    customer: req.customer,
    items,
    category,
    serviceId,
    onlyRelevant,
    billing,
  });

  res.json(data);
}

async function validateOffer(req, res) {
  const couponCode = text(req.body?.couponCode ?? req.body?.code);
  if (!couponCode) throw new HttpError(400, 'Enter a coupon code');
  const address = findAddress(req.customer, req.body?.addressId);
  const result = await quote(req.customer, req.body?.items, address, {
    couponCode,
    shopId: text(req.body?.shopId),
    useWallet: Boolean(req.body?.useWallet),
    paymentMethod: text(req.body?.payment) || 'cod',
    strictCoupon: true,
  });

  res.json({
    valid: true,
    offer: {
      id: result.resolvedOffer?.offerId ? String(result.resolvedOffer.offerId) : null,
      code: result.bill.offerCode,
      name: result.bill.offerName,
      offerType: result.bill.offerType,
      discount: result.bill.discount,
      deliveryDiscount: result.bill.deliveryDiscount,
      pickupDiscount: result.bill.pickupDiscount,
      eligibleAmount: result.bill.eligibleAmount,
      autoApplied: result.bill.autoApplied,
    },
    items: result.items.map(({ serviceId, name, category, unit, qty, price, amount, isOfferEligible }) => ({
      id: serviceId,
      name,
      category,
      unit,
      qty,
      price,
      amount,
      isOfferEligible,
    })),
    bill: { ...result.bill, gst: { ...result.bill.gst, seller: undefined } },
  });
}

async function previewOffer(req, res) {
  const couponCode = text(req.body?.couponCode ?? req.body?.code);
  const removeOffer = req.body?.removeOffer === true;
  const address = findAddress(req.customer, req.body?.addressId);
  const paymentMethod = text(req.body?.payment) || 'cod';
  const useWallet = Boolean(req.body?.useWallet) || paymentMethod === 'wallet';

  const result = await quote(req.customer, req.body?.items, address, {
    couponCode,
    shopId: text(req.body?.shopId),
    removeOffer,
    useWallet,
    paymentMethod,
    strictCoupon: Boolean(couponCode) && req.body?.strict !== false,
  });

  res.json({
    items: result.items.map(({ serviceId, name, category, unit, qty, price, amount, isOfferEligible }) => ({
      id: serviceId,
      name,
      category,
      unit,
      qty,
      price,
      amount,
      isOfferEligible,
    })),
    offer: result.resolvedOffer
      ? {
          id: String(result.resolvedOffer.offerId),
          code: result.bill.offerCode,
          name: result.bill.offerName,
          offerType: result.bill.offerType,
          discount: result.bill.discount,
          eligibleAmount: result.bill.eligibleAmount,
          autoApplied: result.bill.autoApplied,
        }
      : null,
    couponError: result.couponError || '',
    bill: { ...result.bill, gst: { ...result.bill.gst, seller: undefined } },
  });
}

export { listOffers, getOffer, createOffer, updateOffer, updateOfferStatus, deleteOffer, listRedemptions, getAnalytics, exportAnalyticsCsv, getOfferSettings, updateOfferSettings, getOfferImage, getAvailableOffers, validateOffer, previewOffer };
