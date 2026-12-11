/** Prices a customer's basket, handles offer reservations, wallet split, and creates orders. */
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Order } from '../models/Order.js';
import { Customer } from '../models/Customer.js';
import { Service, SERVICE_CATEGORIES } from '../models/Catalog.js';
import { Counter, nextNumber } from '../models/Counter.js';
import { PaymentSession } from '../models/PaymentSession.js';
import { getSettings } from '../models/Settings.js';
import { computeBill } from './billing.js';
import { moveMoney, getBalance } from './wallet.js';
import { validateAndResolveOffer, reserveOfferRedemptions, confirmOfferRedemptions, releaseOfferRedemptions, buildOrderOfferSnapshot, expireStaleReservations } from './offerService.js';
import { activeZones } from './zones.js';
import { assertRoom } from './capacity.js';
import { shopServices, openShop } from './shops.js';
import { resolveForCheckout, resolveForQuote } from './checkoutLogistics.js';
import { assertActive as assertSubscriptionActive } from './subscription.js';
import * as razorpay from './razorpay.js';
import { HttpError, text } from '../utils/http.js';

const MAX_LINES = 50;
const MAX_QUANTITY = 99;
// Pickup days and slot rules: see services/checkoutLogistics.js.
const DELIVERY_AFTER_DAYS = 2;
const FIRST_ORDER_NUMBER = 1000;
const paymentSecret = () => process.env.LAUNDRY_PAYMENT_SECRET || 'freshfold-gateway-dev-secret';

/** Prices come from the catalogue; the app only says which items and how many. */
async function readItems(input, { session, shop } = {}) {
  if (!Array.isArray(input) || !input.length || input.length > MAX_LINES) {
    throw new HttpError(400, 'Add items to your order');
  }
  const quantities = new Map();
  for (const line of input) {
    const qty = Number(line?.qty);
    if (!mongoose.isValidObjectId(line?.id) || !Number.isInteger(qty) || qty < 1 || qty > MAX_QUANTITY) {
      throw new HttpError(400, 'Check the items in your order');
    }
    quantities.set(String(line.id), (quantities.get(String(line.id)) ?? 0) + qty);
  }

  // A partner shop sells from its own list.
  const services = shop
    ? (await shopServices(shop, { session }))
        .filter((s) => quantities.has(s.id))
        .map((s) => ({
          _id: s.id,
          id: s.id,
          name: s.name,
          category: s.categoryName || s.category,
          categoryId: s.categoryId ?? null,
          categoryName: s.categoryName || '',
          subcategoryId: s.subcategoryId ?? null,
          subcategoryName: s.subcategoryName || '',
          serviceType: s.serviceType,
          days: s.days,
          pricingModel: s.unit,
          price: s.price,
        }))
    : await Service.find({ _id: { $in: [...quantities.keys()] }, available: true }).session(session ?? null);

  if (services.length !== quantities.size) {
    throw new HttpError(409, 'An item is no longer available. Review your basket.');
  }
  return services.map((s) => ({
    serviceId: s._id,
    name: s.name,
    category: s.category,
    categoryId: s.categoryId ?? null,
    categoryName: s.categoryName ?? '',
    subcategoryId: s.subcategoryId ?? null,
    subcategoryName: s.subcategoryName ?? '',
    serviceType: s.serviceType,
    days: s.days,
    unit: s.pricingModel,
    qty: quantities.get(s.id),
    price: s.price,
    amount: s.price * quantities.get(s.id),
  }));
}

/**
 * Charges, offers, wallet deduction, minimum order and pickup times follow
 * the zone of `address` and server-verified prices.
 */
async function quote(
  customer,
  input,
  address,
  {
    couponCode = '',
    removeOffer = false,
    useWallet = false,
    paymentMethod = 'cod',
    strictCoupon = false,
    shopId = '',
    logistics = {},
  } = {},
) {
  await expireStaleReservations();
  const shop = shopId ? await openShop(shopId) : null;
  const items = await readItems(input, { shop });
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  const [freshCustomer, settings, zones, walletBalance] = await Promise.all([
    Customer.findById(customer._id).select('joinedAt'),
    getSettings(),
    activeZones(),
    getBalance(customer._id),
  ]);
  // Methods, zones and leg fees come from the server, never from the app.
  const legs = resolveForQuote({
    body: { ...logistics, addressId: address?.id },
    // The signed-in customer: the fresh copy above holds only the wallet.
    customer,
    settings,
    zones,
    shop,
  });
  const { zone, outside } = legs;
  const rules = { ...legs.rules, billing: legs.billing };

  let resolvedOffer = null;
  let couponError = '';
  try {
    resolvedOffer = await validateAndResolveOffer({
      customer: freshCustomer ?? customer,
      items,
      couponCode,
      removeOffer,
      billing: rules.billing,
      settings,
    });
  } catch (err) {
    if (strictCoupon || !couponCode) throw err;
    couponError = err.message;
    // Fallback to automatic offer if not explicitly removed
    if (!removeOffer) {
      resolvedOffer = await validateAndResolveOffer({
        customer: freshCustomer ?? customer,
        items,
        couponCode: '',
        removeOffer: false,
        billing: rules.billing,
        settings,
      });
    }
  }

  const eligibleSet = new Set(resolvedOffer?.eligibleItemIds ?? []);
  const annotatedItems = items.map((item) => ({
    ...item,
    isOfferEligible: resolvedOffer ? eligibleSet.has(String(item.serviceId)) : false,
  }));

  const bill = computeBill({
    subtotal,
    billing: rules.billing,
    offer: resolvedOffer,
    walletBalance,
    useWallet: Boolean(useWallet),
    paymentMethod,
    offerSettings: settings.offerSettings ?? {},
    pickupFee: legs.fees.pickupFee,
    deliveryFee: legs.fees.deliveryFee,
  });

  return {
    items: annotatedItems,
    bill,
    resolvedOffer,
    couponError,
    rules,
    slots: rules.slots,
    zone,
    outside,
    settings,
    legs,
  };
}

/** The customer's saved address with this id, or null. */
const findAddress = (customer, id) =>
  customer.addresses.id(mongoose.isValidObjectId(id) ? id : null);

/** "FF-1057". Starts after the highest number already in use. */
async function nextOrderCode() {
  if (!(await Counter.exists({ _id: 'order' }))) {
    const codes = await Order.find().distinct('code');
    const highest = codes.reduce((max, code) => Math.max(max, Number(code.slice(3)) || 0), FIRST_ORDER_NUMBER);
    await Counter.updateOne({ _id: 'order' }, { $setOnInsert: { seq: highest } }, { upsert: true });
  }
  return `FF-${await nextNumber('order')}`;
}

function serviceName(items) {
  const names = [...new Set(items.map((item) => item.categoryName || SERVICE_CATEGORIES[item.category] || item.category))];
  return names.length > 1 ? 'Mixed services' : names[0];
}

const otp = () => String(crypto.randomInt(0, 10000)).padStart(4, '0');

function signPaymentPayload(gatewayOrderId, gatewayPaymentId) {
  return crypto
    .createHmac('sha256', paymentSecret())
    .update(`${gatewayOrderId}|${gatewayPaymentId}`)
    .digest('hex');
}

function verifyPaymentSignature(gatewayOrderId, gatewayPaymentId, signature) {
  if (!signature) return false;
  const expected = signPaymentPayload(gatewayOrderId, gatewayPaymentId);
  const a = Buffer.from(String(signature), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Shared transactional computation for checkout (COD, Wallet, or Online Initiation). */
async function prepareTransactionalCheckout({ customer, body, method, session }) {
  await assertSubscriptionActive(customer._id);

  const address = findAddress(customer, body?.addressId);
  if (!address) throw new HttpError(400, 'Choose an address');

  const instructions = text(body?.instructions);
  if (instructions.length > 200) throw new HttpError(400, 'Instructions can have up to 200 characters');

  // Serialize concurrent checkouts by this customer via document write lock
  const freshCustomer = await Customer.findOneAndUpdate(
    { _id: customer._id },
    { $set: { checkoutLockAt: new Date() } },
    { session, returnDocument: 'after' },
  );
  if (!freshCustomer) throw new HttpError(404, 'Customer not found');

  const shop = text(body?.shopId) ? await openShop(text(body.shopId), { session }) : null;
  const items = await readItems(body?.items, { session, shop });
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  const [settings, zones] = await Promise.all([
    getSettings(),
    activeZones().session(session),
  ]);
  // The slowest item sets the return day.
  const turnaround = Math.max(...items.map((item) => item.days ?? DELIVERY_AFTER_DAYS));
  // Methods, addresses, zones, times and leg fees, all checked here. Once zones
  // exist, an address a driver goes to must be inside one the shop serves.
  const legs = resolveForCheckout({ body, customer: freshCustomer, settings, zones, shop, turnaround });
  const { zone, outside } = legs;
  const rules = { ...legs.rules, billing: legs.billing };

  if (subtotal < rules.minOrder) {
    throw new HttpError(400, `The minimum order is ₹${rules.minOrder}`);
  }
  if (method === 'cod' && !rules.codEnabled) {
    throw new HttpError(409, 'Cash on delivery is not available');
  }

  const { schedule } = legs;
  // Driver pickups are limited per slot; customers walking in are not.
  if (legs.needsCapacity) await assertRoom(legs.firstSlot, schedule.pickupDay, session);
  const couponCode = text(body?.couponCode);
  const removeOffer = body?.removeOffer === true;
  const useWallet = Boolean(body?.useWallet) || method === 'wallet';

  const resolvedOffer = await validateAndResolveOffer({
    customer: freshCustomer,
    items,
    couponCode,
    removeOffer,
    billing: rules.billing,
    settings,
    session,
  });

  if (
    method === 'wallet' &&
    resolvedOffer &&
    settings.offerSettings?.walletCombinableWithOffers === false
  ) {
    throw new HttpError(409, 'Wallet payment cannot be combined with offers');
  }

  const bill = computeBill({
    subtotal,
    billing: rules.billing,
    offer: resolvedOffer,
    walletBalance: await getBalance(freshCustomer._id, { session }),
    useWallet,
    paymentMethod: method,
    offerSettings: settings.offerSettings ?? {},
    pickupFee: legs.fees.pickupFee,
    deliveryFee: legs.fees.deliveryFee,
  });

  if (body?.expectedTotal !== undefined && body?.expectedTotal !== null) {
    const expected = Number(body.expectedTotal);
    if (expected !== bill.total && expected !== bill.finalPayable) {
      throw new HttpError(409, 'Prices have changed. Check the new total.');
    }
  }

  if (method === 'wallet' && bill.finalPayable > 0) {
    throw new HttpError(409, 'The wallet balance is too low');
  }

  const eligibleSet = new Set(resolvedOffer?.eligibleItemIds ?? []);
  const annotatedItems = items.map((item) => ({
    ...item,
    isOfferEligible: resolvedOffer ? eligibleSet.has(String(item.serviceId)) : false,
  }));

  const {
    freeDeliveryAbove: _unused,
    offerName: _oname,
    offerId: _oid,
    offerType: _otype,
    autoApplied: _auto,
    appliedOffers: _applied,
    ...money
  } = bill;

  const draft = {
    ...money,
    ...schedule,
    // An app that did not choose keeps the original flow: see checkoutLogistics.readMethods.
    ...(!legs.methods.legacy && { pickupMethod: legs.methods.pickup, returnMethod: legs.methods.ret }),
    // Each leg's fee is what was charged for it, after its offer discount.
    pickupDetails: { ...legs.pickupDetails, fee: bill.pickupFee },
    returnDetails: { ...legs.returnDetails, fee: bill.deliveryFee },
    customer: freshCustomer._id,
    customerName: freshCustomer.name,
    phone: freshCustomer.phone,
    address: address.line,
    area: address.area,
    location: address.location,
    zone: zone ? { id: zone._id, name: zone.name } : undefined,
    outsideZone: outside,
    shop: shop
      ? {
          id: shop._id,
          name: shop.name,
          address: shop.address,
          lat: shop.location.lat,
          lng: shop.location.lng,
          commissionRate: shop.commissionRate ?? settings.shopCommissionRate,
          commissionGstRate: settings.billing.gst.enabled ? settings.billing.gst.feeRate : 0,
        }
      : undefined,
    service: serviceName(annotatedItems),
    pieces: annotatedItems.reduce((sum, item) => sum + item.qty, 0),
    items: annotatedItems,
    instructions,
    pickupOtp: otp(),
    deliveryOtp: otp(),
    placedAt: new Date(),
  };

  return { freshCustomer, settings, resolvedOffer, bill, draft, items: annotatedItems };
}

/** Places a COD or Wallet order atomically (with offer reservation + immediate confirmation). */
async function placeOrder(customer, body) {
  await expireStaleReservations();
  const method = text(body?.payment);
  if (!['cod', 'wallet'].includes(method)) throw new HttpError(400, 'Choose a payment method');

  const code = await nextOrderCode();
  const session = await mongoose.startSession();
  let createdOrder;

  try {
    await session.withTransaction(async () => {
      const { freshCustomer, settings, resolvedOffer, bill, draft, items } =
        await prepareTransactionalCheckout({ customer, body, method, session });

      const redemptions = await reserveOfferRedemptions({
        resolvedOffer,
        customer: freshCustomer,
        items,
        orderCode: code,
        paymentMethod: method,
        bill,
        settings,
        session,
      });

      if (bill.walletDeduction > 0) {
        await moveMoney(
          freshCustomer._id,
          {
            type: 'spent',
            title: 'Order payment',
            detail: `#${code}`,
            amount: -bill.walletDeduction,
          },
          { session },
        );
      }

      const fullyWalletPaid = method === 'wallet' || bill.finalPayable === 0;
      const orderDoc = new Order({
        ...draft,
        code,
        offerSnapshot: buildOrderOfferSnapshot(resolvedOffer, bill, redemptions[0]),
        payment: {
          method: fullyWalletPaid && method !== 'cod' ? 'wallet' : method,
          paid: fullyWalletPaid,
          walletPaid: bill.walletDeduction,
          gatewayPaid: 0,
        },
      });
      await orderDoc.save({ session });

      if (redemptions.length) {
        await confirmOfferRedemptions({
          redemptionIds: redemptions.map((r) => r._id),
          orderId: orderDoc._id,
          orderCode: code,
          session,
        });
      }

      createdOrder = orderDoc;
    });
  } finally {
    await session.endSession();
  }

  return createdOrder;
}

/**
 * Initiates an online payment session:
 * - Safely reserves coupon usage & optional wallet deduction
 * - Does NOT confirm redemption or create a dispatchable Order until payment verification succeeds
 */
async function initiateOnlineOrder(customer, body) {
  const live = razorpay.isConfigured();
  if (!live && process.env.NODE_ENV === 'production') {
    throw new HttpError(503, 'Online payment is not available. Choose another method.');
  }
  await expireStaleReservations();

  const session = await mongoose.startSession();
  let result;

  try {
    await session.withTransaction(async () => {
      const { freshCustomer, settings, resolvedOffer, bill, draft, items } =
        await prepareTransactionalCheckout({ customer, body, method: 'online', session });

      // If wallet completely covered the bill, finalize immediately as wallet-paid order
      if (bill.finalPayable === 0) {
        const code = await nextOrderCode();
        const redemptions = await reserveOfferRedemptions({
          resolvedOffer,
          customer: freshCustomer,
          items,
          orderCode: code,
          paymentMethod: 'wallet',
          bill,
          settings,
          session,
        });
        if (bill.walletDeduction > 0) {
          await moveMoney(
            freshCustomer._id,
            { type: 'spent', title: 'Order payment', detail: `#${code}`, amount: -bill.walletDeduction },
            { session },
          );
        }
        const orderDoc = new Order({
          ...draft,
          code,
          offerSnapshot: buildOrderOfferSnapshot(resolvedOffer, bill, redemptions[0]),
          payment: {
            method: 'wallet',
            paid: true,
            walletPaid: bill.walletDeduction,
            gatewayPaid: 0,
          },
        });
        await orderDoc.save({ session });
        if (redemptions.length) {
          await confirmOfferRedemptions({
            redemptionIds: redemptions.map((r) => r._id),
            orderId: orderDoc._id,
            orderCode: code,
            session,
          });
        }
        result = { completedImmediately: true, order: orderDoc };
        return;
      }

      const gatewayOrderId = `PAY_${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
      const ttlMinutes = settings.offerSettings?.reservationTtlMinutes ?? 15;
      const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

      const ps = new PaymentSession({
        gatewayOrderId,
        customer: freshCustomer._id,
        status: 'pending',
        amount: bill.finalPayable,
        walletDeduction: bill.walletDeduction,
        orderDraft: {
          ...draft,
          offerSnapshot: buildOrderOfferSnapshot(resolvedOffer, bill, null),
        },
        offerId: resolvedOffer?.offerId ?? null,
        offerCode: resolvedOffer?.code ?? '',
        expiresAt,
      });

      const redemptions = await reserveOfferRedemptions({
        resolvedOffer,
        customer: freshCustomer,
        items,
        paymentSessionId: ps._id,
        paymentMethod: 'online',
        bill,
        settings,
        session,
      });
      if (redemptions[0]) {
        ps.redemptionId = redemptions[0]._id;
        ps.orderDraft.offerSnapshot.redemptionId = redemptions[0]._id;
      }

      if (bill.walletDeduction > 0) {
        await moveMoney(
          freshCustomer._id,
          {
            type: 'spent',
            title: 'Checkout wallet hold',
            detail: gatewayOrderId,
            amount: -bill.walletDeduction,
          },
          { session },
        );
      }

      await ps.save({ session });

      const samplePaymentId = `PG_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      result = {
        completedImmediately: false,
        paymentSession: {
          id: ps.id,
          gatewayOrderId: ps.gatewayOrderId,
          amount: ps.amount,
          walletDeduction: ps.walletDeduction,
          currency: ps.currency,
          expiresAt: ps.expiresAt,
          // Without a gateway, the app can complete a simulated payment.
          ...(!live && {
            demoPaymentId: samplePaymentId,
            demoSignature: signPaymentPayload(ps.gatewayOrderId, samplePaymentId),
          }),
        },
        bill,
      };
    });
  } finally {
    await session.endSession();
  }

  if (live && !result.completedImmediately) {
    const { id, amount, gatewayOrderId } = result.paymentSession;
    try {
      const realOrderId = await razorpay.createGatewayOrder(amount, gatewayOrderId);
      await PaymentSession.updateOne({ _id: id }, { gatewayOrderId: realOrderId });
      Object.assign(result.paymentSession, { gatewayOrderId: realOrderId, keyId: razorpay.keyId() });
    } catch (err) {
      // Releases the offer and wallet money held for this attempt.
      await failOnlinePayment(customer, { paymentSessionId: id, reason: 'Gateway unavailable' });
      throw err;
    }
  }

  return result;
}

/**
 * Verifies an online payment callback idempotently:
 * - Duplicate callbacks return the already-created Order without re-confirming redemption
 * - Only verified pending sessions confirm coupon redemption and create the Order
 */
async function verifyOnlinePayment(customer, body) {
  const gatewayOrderId = text(body?.gatewayOrderId);
  const paymentSessionId = text(body?.paymentSessionId);
  const live = razorpay.isConfigured();
  if (!live && process.env.NODE_ENV === 'production') throw new HttpError(503, 'Online payment is not available');
  const gatewayPaymentId =
    text(body?.gatewayPaymentId) || (live ? '' : `PG_${crypto.randomBytes(6).toString('hex').toUpperCase()}`);
  const signature = text(body?.signature);

  if (!gatewayOrderId && !paymentSessionId) {
    throw new HttpError(400, 'Payment session reference is required');
  }

  const lookup = paymentSessionId
    ? { _id: mongoose.isValidObjectId(paymentSessionId) ? paymentSessionId : null, customer: customer._id }
    : { gatewayOrderId, customer: customer._id };

  const existing = await PaymentSession.findOne(lookup);
  if (!existing) throw new HttpError(404, 'Payment session not found');

  // Idempotent return on repeated payment callbacks
  if (existing.status === 'succeeded' && existing.orderCode) {
    const order = await Order.findOne({ code: existing.orderCode, customer: customer._id });
    if (order) return { order, duplicate: true };
  }
  if (live) {
    // Only the gateway's own signature proves that money was paid.
    if (!razorpay.isSigned(existing.gatewayOrderId, gatewayPaymentId, signature)) {
      throw new HttpError(400, 'The payment could not be verified');
    }
  } else if (signature && !verifyPaymentSignature(existing.gatewayOrderId, gatewayPaymentId, signature)) {
    throw new HttpError(400, 'Invalid payment verification signature');
  }

  const closed = existing.status === 'failed' || existing.status === 'expired';
  if (closed || existing.expiresAt <= new Date()) {
    await expireStaleReservations();
    // Money paid too late for the order goes to the wallet, once.
    if (live) await refundLatePayment(existing, gatewayPaymentId);
    throw new HttpError(
      409,
      live
        ? 'The payment session had ended. Your payment has been added to your wallet.'
        : 'This payment session has already failed or expired',
    );
  }

  const code = await nextOrderCode();
  const session = await mongoose.startSession();
  let finalOrder = null;
  let duplicate = false;

  try {
    await session.withTransaction(async () => {
      const claimed = await PaymentSession.findOneAndUpdate(
        { _id: existing._id, status: 'pending', expiresAt: { $gt: new Date() } },
        { status: 'succeeded', gatewayPaymentId, verifiedAt: new Date() },
        { session, returnDocument: 'after' },
      );

      if (!claimed) {
        const latest = await PaymentSession.findById(existing._id).session(session);
        if (latest?.status === 'succeeded' && latest.orderCode) {
          finalOrder = await Order.findOne({ code: latest.orderCode }).session(session);
          duplicate = true;
          return;
        }
        throw new HttpError(409, 'Payment session is no longer pending');
      }

      const orderDoc = new Order({
        ...claimed.orderDraft,
        code,
        placedAt: new Date(),
        payment: {
          method: 'online',
          paid: true,
          walletPaid: claimed.walletDeduction ?? 0,
          gatewayPaid: claimed.amount,
          gatewayOrderId: claimed.gatewayOrderId,
          gatewayPaymentId,
        },
      });
      await orderDoc.save({ session });

      if (claimed.redemptionId) {
        await confirmOfferRedemptions({
          redemptionIds: [claimed.redemptionId],
          orderId: orderDoc._id,
          orderCode: code,
          session,
        });
      }

      await PaymentSession.updateOne(
        { _id: claimed._id },
        { orderId: orderDoc._id, orderCode: code },
        { session },
      );

      finalOrder = orderDoc;
    });
  } finally {
    await session.endSession();
  }

  return { order: finalOrder, duplicate };
}

async function refundLatePayment(paymentSession, gatewayPaymentId) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const claimed = await PaymentSession.findOneAndUpdate(
        { _id: paymentSession._id, status: { $ne: 'succeeded' }, gatewayPaymentId: '' },
        { gatewayPaymentId },
        { session },
      );
      if (!claimed) return;
      await moveMoney(
        claimed.customer,
        { type: 'refund', title: 'Late payment', detail: claimed.gatewayOrderId, amount: claimed.amount },
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
}

/** Releases reserved coupon usage and refunds wallet hold when an online payment fails/cancels. */
async function failOnlinePayment(customer, body) {
  const gatewayOrderId = text(body?.gatewayOrderId);
  const paymentSessionId = text(body?.paymentSessionId);
  const reason = text(body?.reason) || 'Payment failed or cancelled by user';

  if (!gatewayOrderId && !paymentSessionId) {
    throw new HttpError(400, 'Payment session reference is required');
  }

  const lookup = paymentSessionId
    ? { _id: mongoose.isValidObjectId(paymentSessionId) ? paymentSessionId : null, customer: customer._id }
    : { gatewayOrderId, customer: customer._id };

  const existing = await PaymentSession.findOne(lookup);
  if (!existing) throw new HttpError(404, 'Payment session not found');

  if (existing.status === 'succeeded') {
    throw new HttpError(409, 'This payment has already succeeded');
  }
  if (existing.status === 'failed' || existing.status === 'expired') {
    return { ok: true, status: existing.status, alreadyReleased: true };
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const ps = await PaymentSession.findOneAndUpdate(
        { _id: existing._id, status: 'pending' },
        { status: 'failed', failureReason: reason },
        { session, returnDocument: 'after' },
      );
      if (!ps) return;

      if (ps.redemptionId) {
        await releaseOfferRedemptions({
          redemptionIds: [ps.redemptionId],
          nextStatus: 'released',
          reason,
          session,
        });
      }

      if (ps.walletDeduction > 0 && !ps.walletRefunded) {
        await moveMoney(
          ps.customer,
          {
            type: 'refund',
            title: 'Payment failed',
            detail: ps.gatewayOrderId,
            amount: ps.walletDeduction,
          },
          { session },
        );
        await PaymentSession.updateOne({ _id: ps._id }, { walletRefunded: true }, { session });
      }
    });
  } finally {
    await session.endSession();
  }

  return { ok: true, status: 'failed', alreadyReleased: false };
}

export { readItems, quote, placeOrder, initiateOnlineOrder, verifyOnlinePayment, failOnlinePayment, signPaymentPayload, findAddress };
