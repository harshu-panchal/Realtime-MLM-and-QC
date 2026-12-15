/**
 * On-site add-on laundry items added once a pickup driver arrives at the customer,
 * before the pickup OTP hand-over completes. Updates order items, pieces, taxes,
 * total and cash due / balance due inside a single transaction.
 */
import mongoose from 'mongoose';
import { Order, STAGE } from '../models/Order.js';
import { Job } from '../models/Job.js';
import { JobEvent } from '../models/JobEvent.js';
import { Service, SERVICE_CATEGORIES } from '../models/Catalog.js';
import { Shop } from '../models/Shop.js';
import { shopServices } from './shops.js';
import { readItems, serviceName } from './checkout.js';
import { halfTax, round2 } from './billing.js';
import { HttpError } from '../utils/http.js';

const MAX_LINES = 50;
const MAX_QTY_PER_LINE = 99;

function canAddOnPickup(order, pickupJob) {
  return Boolean(
    order &&
      !order.cancelled &&
      order.stage <= STAGE.PICKUP_ASSIGNED &&
      pickupJob &&
      pickupJob.type === 'pickup' &&
      pickupJob.status === 'assigned' &&
      pickupJob.tripStatus === 'arrived_at_pickup',
  );
}

/** Authoritative catalog items + prices for adding onto this order. */
async function addOnCatalog(order) {
  if (order.shop?.id) {
    const shop = await Shop.findById(order.shop.id);
    if (!shop) throw new HttpError(404, 'Shop not found');
    const items = await shopServices(shop);
    return items.map(({ id, category, categoryName, name, unit, price }) => ({
      id,
      category,
      categoryName: categoryName || category,
      name,
      unit,
      price,
    }));
  }
  const items = await Service.find({ available: true }).sort({ category: 1, name: 1 });
  return items.map((s) => ({
    id: s.id,
    category: s.category,
    categoryName: SERVICE_CATEGORIES[s.category] || s.category,
    name: s.name,
    unit: s.pricingModel,
    price: s.price,
  }));
}

/** Adds one or more laundry products on-site while the pickup driver has arrived. */
async function addItemsAtPickup(order, itemsInput, { actor = 'driver', actorId = null } = {}) {
  const session = await mongoose.startSession();
  let updatedOrder;
  let updatedJob;
  let added = [];
  let delta = 0;

  try {
    await session.withTransaction(async () => {
      const fresh = await Order.findById(order._id).session(session);
      if (!fresh || fresh.cancelled || fresh.stage > STAGE.PICKUP_ASSIGNED) {
        throw new HttpError(409, 'Extra items can only be added before pickup is completed');
      }

      const job = await Job.findOne({ orderId: fresh.code, type: 'pickup', status: 'assigned' }).session(session);
      if (!job || job.tripStatus !== 'arrived_at_pickup') {
        throw new HttpError(409, 'Extra items can be added once the pickup driver has arrived at the customer');
      }

      const shop = fresh.shop?.id ? await Shop.findById(fresh.shop.id).session(session) : null;
      added = await readItems(itemsInput, { session, shop });

      const byService = new Map();
      const merged = fresh.items.map((item) => {
        const plain = item.toObject?.() ?? { ...item };
        byService.set(String(plain.serviceId), plain);
        return plain;
      });

      for (const extra of added) {
        const existing = byService.get(String(extra.serviceId));
        if (existing) {
          const nextQty = (existing.qty ?? 0) + extra.qty;
          if (nextQty > MAX_QTY_PER_LINE) {
            throw new HttpError(400, `Maximum ${MAX_QTY_PER_LINE} quantity per item`);
          }
          existing.qty = nextQty;
          existing.amount = existing.price * nextQty;
        } else {
          const line = { ...extra, isOfferEligible: false, eligibleDiscount: 0 };
          merged.push(line);
          byService.set(String(extra.serviceId), line);
        }
      }
      if (merged.length > MAX_LINES) {
        throw new HttpError(400, `Up to ${MAX_LINES} item lines are allowed per order`);
      }

      const addedSubtotal = added.reduce((sum, item) => sum + item.amount, 0);
      const newSubtotal = merged.reduce((sum, item) => sum + item.amount, 0);
      const newPieces = merged.reduce((sum, item) => sum + item.qty, 0);
      const discount = fresh.discount ?? 0;
      const discountedServiceAmount = round2(Math.max(0, newSubtotal - discount));
      const feeValue = round2((fresh.pickupFee ?? 0) + (fresh.deliveryFee ?? 0));
      const serviceRate = fresh.gst?.enabled ? (fresh.gst.serviceRate ?? 0) : 0;
      const feeRate = fresh.gst?.enabled ? (fresh.gst.feeRate ?? 0) : 0;
      const serviceHalf = halfTax(discountedServiceAmount, serviceRate);
      const feeHalf = halfTax(feeValue, feeRate);
      const newTax = round2(2 * (serviceHalf + feeHalf));
      const exact = round2(discountedServiceAmount + feeValue + newTax);
      const newTotal = Math.round(exact);
      const newRoundOff = round2(newTotal - exact);
      delta = Math.max(0, newTotal - fresh.total);

      const now = new Date();
      const isCodUnpaid = fresh.payment?.method === 'cod' && !fresh.payment?.paid;
      const newFinalPayable = isCodUnpaid
        ? Math.max(0, newTotal - (fresh.walletDeduction ?? 0))
        : (fresh.finalPayable ?? Math.max(0, fresh.total - (fresh.walletDeduction ?? 0)));

      const addedPieces = added.reduce((sum, item) => sum + item.qty, 0);
      const gstUpdate = fresh.gst?.enabled
        ? {
            'gst.serviceTaxable': discountedServiceAmount,
            'gst.serviceCgst': serviceHalf,
            'gst.serviceSgst': serviceHalf,
            'gst.feeCgst': feeHalf,
            'gst.feeSgst': feeHalf,
          }
        : {};

      const addOnEntries = added.map((a) => ({
        serviceId: a.serviceId,
        name: a.name,
        unit: a.unit,
        qty: a.qty,
        price: a.price,
        amount: a.amount,
        addedBy: actor === 'customer' ? 'customer' : 'driver',
        addedAt: now,
      }));

      const updateDoc = {
        $set: {
          items: merged,
          service: serviceName(merged),
          pieces: newPieces,
          subtotal: newSubtotal,
          discountedServiceAmount,
          tax: newTax,
          roundOff: newRoundOff,
          total: newTotal,
          finalPayable: newFinalPayable,
          ...gstUpdate,
        },
        $push: {
          addOns: { $each: addOnEntries },
          ...(!isCodUnpaid && delta > 0
            ? {
                adjustments: {
                  leg: 'pickup',
                  reason: 'Add-on items at pickup',
                  fee: addedSubtotal,
                  gst: round2(delta - addedSubtotal),
                  amount: delta,
                  settledBy: 'cash_due',
                  at: now,
                },
              }
            : {}),
        },
        ...(!isCodUnpaid && delta > 0 ? { $inc: { balanceDue: delta } } : {}),
      };

      updatedOrder = await Order.findOneAndUpdate(
        { _id: fresh._id, cancelled: false, stage: { $lte: STAGE.PICKUP_ASSIGNED } },
        updateDoc,
        { returnDocument: 'after', session },
      );
      if (!updatedOrder) {
        throw new HttpError(409, 'This order just changed. Refresh and try again.');
      }

      updatedJob = await Job.findOneAndUpdate(
        { _id: job._id, status: 'assigned', tripStatus: 'arrived_at_pickup' },
        {
          $set: {
            pieces: Math.max(job.pieces ?? 0, newPieces),
            service: updatedOrder.service,
          },
        },
        { returnDocument: 'after', session },
      );
      if (!updatedJob) {
        throw new HttpError(409, 'Pickup status has changed. Refresh and try again.');
      }

      await JobEvent.create(
        [
          {
            orderCode: updatedOrder.code,
            job: updatedJob._id,
            driver: updatedJob.driver,
            action: 'pickup_addon_added',
            leg: 'pickup',
            actorType: actor === 'customer' ? 'customer' : 'driver',
            actorId,
            note: `+${addedPieces} ${addedPieces === 1 ? 'piece' : 'pieces'} (₹${delta})`,
            at: now,
          },
        ],
        { session },
      );
    });
  } finally {
    await session.endSession();
  }

  return { order: updatedOrder, job: updatedJob, added, delta };
}

export { canAddOnPickup, addOnCatalog, addItemsAtPickup };
