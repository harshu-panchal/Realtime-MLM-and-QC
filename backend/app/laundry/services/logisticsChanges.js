/**
 * Changing how a booking's clothes travel after it is placed.
 *
 *   - A customer's change before the shop has acted on the booking applies at once.
 *   - Any other change is a request the other side approves or rejects: the
 *     shop approves a customer's, the customer approves a shop's proposal (for
 *     example when the shop can no longer deliver). Nothing changes silently.
 *   - Once the clothes are at the shop the pickup method is fixed; the return
 *     may change only with approval, until a driver has the clothes.
 *   - A higher fee needs the customer's confirmation of the exact amount. The
 *     booking's original charges are never rewritten: the difference is an
 *     adjustment, refunded to the wallet or settled in cash at the last hand-over.
 *
 * Every request and decision stays in `order.changes` and the JobEvent trail.
 */
import mongoose from 'mongoose';
import { Order, STAGE } from '../models/Order.js';
import { Shop } from '../models/Shop.js';
import { getSettings } from '../models/Settings.js';
import { activeZones, placeIn, rulesFor } from './zones.js';
import { hasPoint } from './distance.js';
import * as L from './logistics.js';
import { round2 } from './billing.js';
import { atTime, addDays, dayKey } from '../utils/time.js';
import { HttpError, text } from '../utils/http.js';
import * as __orders from './orders.js';
import * as __assignment from './assignment.js';

const PARTIES = { customer: 'seller', seller: 'customer' };
// The trip name in assignment and the audit trail for each leg.
const TRIP = { pickup: 'pickup', return: 'delivery' };

const pending = (order) => (order.changes ?? []).find((c) => c.status === 'pending') ?? null;

const changeView = (c) => ({
  id: c.id,
  leg: c.leg,
  fromMethod: c.fromMethod,
  toMethod: c.toMethod,
  fromLabel: L.LABELS[c.fromMethod] ?? c.fromMethod,
  toLabel: L.LABELS[c.toMethod] ?? c.toMethod,
  slotId: c.slotId ?? null,
  address: c.address?.line ?? null,
  requestedBy: c.requestedBy,
  status: c.status,
  feeBefore: c.feeBefore ?? 0,
  feeAfter: c.feeAfter ?? 0,
  amount: c.amount ?? 0,
  reason: c.reason ?? '',
  requestedAt: c.requestedAt,
  decidedAt: c.decidedAt ?? null,
  decidedBy: c.decidedBy ?? null,
  decisionNote: c.decisionNote ?? '',
});

function pendingView(order) {
  const c = pending(order);
  return c ? changeView(c) : null;
}

const historyView = (order) => (order.changes ?? []).map(changeView);

// ---------------------------------------------------------------- what may change

/** Why this leg cannot change now, or null. `approved` says whether the other side has agreed. */
function whyLocked(order, leg, settings) {
  if (order.cancelled) return 'This booking is cancelled';
  if (order.stage === STAGE.DELIVERED) return 'This booking is complete';
  if (leg === 'pickup') {
    if (order.stage > STAGE.PICKUP_ASSIGNED || order.shopReceivedAt) {
      return 'The clothes are already with the shop, so the pickup cannot change';
    }
    return null;
  }
  if (order.stage === STAGE.OUT_FOR_DELIVERY || order.shopHandedAt) {
    return 'The clothes are already on their way back';
  }
  if (leg === 'return' && order.stage === STAGE.READY && order.returnDetails?.choicePending) {
    return 'Choose driver delivery or self-collection first';
  }
  if (order.stage >= STAGE.PICKED_UP && !settings.logistics.returnChangeAfterHandover) {
    return 'The return can no longer be changed for this booking';
  }
  return null;
}

/**
 * Whether the change needs the other side's approval. Only a customer acting
 * before the shop has done anything may change without asking.
 */
const needsApproval = (order, actor) => actor !== 'customer' || L.sellerEngaged(order);

/**
 * Resolves the target address/zone, day, slot and fees for switching or confirming one leg.
 * Keeps checkout, change-requests and ready-time return choices on one fee & zone source of truth.
 */
async function planMethodForLeg(
  order,
  leg,
  toMethod,
  { settings, shop, zones, customer, addressId, dayInput, slotInput, allowOpenSlotFallback = false },
) {
  const current = L.methodsOf(order);
  const kinds = leg === 'pickup' ? Object.values(L.PICKUP) : Object.values(L.RETURN);
  const fromMethod = leg === 'pickup' ? current.pickup : current.ret;
  if (!kinds.includes(toMethod)) throw new HttpError(400, 'Choose a pickup or return method');

  const option = L.optionsFor(settings, shop, zones)[toMethod];
  if ((toMethod !== fromMethod || allowOpenSlotFallback) && !option.enabled) {
    throw new HttpError(409, `${L.LABELS[toMethod]} is not available: ${option.reason}.`);
  }

  // A driver leg needs an address the shop serves: a saved one the customer
  // chooses, or the booking's own for a shop's proposal.
  const self = toMethod === L.PICKUP.SELF || toMethod === L.RETURN.SELF;
  let address = null;
  let zone = null;
  if (!self) {
    const saved =
      customer && addressId
        ? customer.addresses.id(mongoose.isValidObjectId(addressId) ? addressId : null)
        : null;
    if (customer && addressId && !saved) throw new HttpError(400, 'Choose one of your addresses');
    const place = saved
      ? { line: saved.line, area: saved.area, location: saved.location }
      : (() => {
          const p = L.legPlace(order, TRIP[leg]);
          return { line: p.address, area: p.area, location: p.location };
        })();
    const where = placeIn(zones, place.location);
    if (where.outside || !where.zone) throw new HttpError(409, 'That address is outside our service zones');
    L.assertServesLeg(settings, shop, zones, where.zone, leg);
    address = place;
    zone = where.zone;
  }

  // The time: a new one if asked, else the current one if it still fits the new method.
  const rules = rulesFor(settings, zone ?? (shop ? L.shopZone(zones, shop) : null), L.vendorOf(shop));
  const slots = L.legSlots(toMethod, { settings, shop, zoneSlots: rules.slots });
  const details = leg === 'pickup' ? order.pickupDetails : order.returnDetails;
  let day = leg === 'pickup' ? (dayInput || order.pickupDay) : (dayInput || order.deliveryDay || dayKey());
  if (leg === 'return' && toMethod === L.RETURN.SELF) day = L.nextOpenDay(shop, day, slots);
  const currentSlot = leg === 'pickup' ? order.pickupSlot : (order.returnSlot ?? details?.slotId);
  const asked = text(slotInput);
  let slot = slots.find((s) => s.id === (asked || currentSlot)) ?? (asked ? null : slots[0]);
  if (!asked && allowOpenSlotFallback && toMethod === L.RETURN.SELF && slot && !L.shopOpen(shop, day, slot)) {
    slot = slots.find((s) => L.shopOpen(shop, day, s)) ?? slot;
  }
  if (!slot) throw new HttpError(400, 'Choose a time');
  if (leg === 'pickup') {
    const why = L.whySlotClosed(toMethod, slot, day, { settings, shop });
    if (why) throw new HttpError(409, `That time cannot be chosen: ${why.toLowerCase()}`);
  } else if (toMethod === L.RETURN.SELF && !L.shopOpen(shop, day, slot)) {
    throw new HttpError(409, 'The shop is closed at that time. Choose another.');
  }

  // The fee from today's settings; the difference from what this leg costs now.
  const methods = { ...current, [leg === 'pickup' ? 'pickup' : 'ret']: toMethod };
  const fees = L.legFees(settings, shop, methods, { pickupBilling: rules.billing, returnBilling: rules.billing });
  const feeAfter = leg === 'pickup' ? fees.pickupFee : fees.deliveryFee;
  const feeBefore = details?.fee ?? (leg === 'pickup' ? order.pickupFee : order.deliveryFee) ?? 0;
  const delta = round2(feeAfter - feeBefore);
  const rate = order.gst?.enabled ? (order.gst.feeRate ?? 0) : 0;
  const gst = round2((delta * rate) / 100);
  const amount = Math.round(delta + gst);

  return {
    leg,
    fromMethod,
    toMethod,
    slot,
    day,
    address,
    shop,
    details,
    currentSlot,
    self,
    feeBefore,
    feeAfter,
    delta,
    gst,
    amount,
  };
}

/**
 * Works out the change: the new leg, its time and what it costs, checked against
 * what the admin and the shop offer now. Saves nothing.
 */
async function plan(order, actor, input, { customer } = {}) {
  const leg = text(input?.leg);
  if (!['pickup', 'return'].includes(leg)) throw new HttpError(400, 'Choose the pickup or the return');
  const settings = await getSettings();
  if (actor === 'customer' && !settings.logistics.customerChangesEnabled) {
    throw new HttpError(403, 'Changes to pickup and return are switched off. Contact support.');
  }
  const locked = whyLocked(order, leg, settings);
  if (locked) throw new HttpError(409, locked);
  if (pending(order)) throw new HttpError(409, 'Another change is waiting for an answer. Wait for it, or withdraw it.');
  const used = (order.changes ?? []).filter((c) => c.status === 'applied' || c.status === 'pending').length;
  if (used >= settings.logistics.maxChangesPerOrder) {
    throw new HttpError(409, 'This booking cannot be changed again. Contact support.');
  }

  const [shop, zones] = await Promise.all([order.shop?.id ? Shop.findById(order.shop.id) : null, activeZones()]);
  const current = L.methodsOf(order);
  const fromMethod = leg === 'pickup' ? current.pickup : current.ret;
  const toMethod = text(input?.method) || fromMethod;
  const resolved = await planMethodForLeg(order, leg, toMethod, {
    settings,
    shop,
    zones,
    customer,
    addressId: text(input?.addressId),
    dayInput: text(input?.day),
    slotInput: text(input?.slot),
  });

  const sameAddress = (resolved.address?.line ?? null) === (resolved.self ? null : (resolved.details?.address ?? order.address));
  if (
    resolved.toMethod === resolved.fromMethod &&
    resolved.slot.id === resolved.currentSlot &&
    resolved.day === (resolved.details?.day ?? resolved.day) &&
    (resolved.self || sameAddress)
  ) {
    throw new HttpError(400, 'Nothing would change');
  }

  return {
    leg: resolved.leg,
    fromMethod: resolved.fromMethod,
    toMethod: resolved.toMethod,
    slot: resolved.slot,
    day: resolved.day,
    address: resolved.address,
    shop: resolved.shop,
    feeBefore: resolved.feeBefore,
    feeAfter: resolved.feeAfter,
    delta: resolved.delta,
    gst: resolved.gst,
    amount: resolved.amount,
    needsApproval: needsApproval(order, actor),
    approver: needsApproval(order, actor) ? PARTIES[actor] : null,
  };
}

const planView = (p) => ({
  leg: p.leg,
  fromMethod: p.fromMethod,
  toMethod: p.toMethod,
  toLabel: L.LABELS[p.toMethod],
  slot: L.slotView(p.slot),
  day: p.day,
  address: p.address?.line ?? null,
  feeBefore: p.feeBefore,
  feeAfter: p.feeAfter,
  amount: p.amount,
  needsApproval: p.needsApproval,
  approver: p.approver,
});

// ---------------------------------------------------------------- applying

/** The leg as it will be saved. */
function newDetails(order, p) {
  const old = (p.leg === 'pickup' ? order.pickupDetails : order.returnDetails)?.toObject?.() ?? {};
  const self = p.toMethod === L.PICKUP.SELF || p.toMethod === L.RETURN.SELF;
  return {
    ...old,
    method: p.toMethod,
    address: self ? undefined : p.address.line,
    area: self ? undefined : p.address.area,
    location: self ? undefined : p.address.location,
    shopAddress: self ? (p.shop?.address ?? order.shop?.address) : undefined,
    shopLocation: self && p.shop?.location ? { lat: p.shop.location.lat, lng: p.shop.location.lng } : undefined,
    day: p.day,
    slotId: p.slot.id,
    slotLabel: p.slot.label,
    scheduledAt: atTime(p.day, p.slot.start),
    windowEndAt: atTime(p.day, p.slot.end),
    fee: p.feeAfter,
    reminderAt: undefined,
    missedAt: undefined,
  };
}

/** Computes fee adjustment / refund inside an active transaction, shared between changes and return choice. */
async function settleFeeAdjustment(fresh, p, { now, reason, session }) {
  const { refundOrder, collectedAmount } = __orders;
  let balance = 0;
  let settledBy = null;
  if (p.amount > 0) {
    balance = p.amount;
    settledBy = 'cash_due';
  } else if (p.amount < 0) {
    const paidLeft = Math.max(collectedAmount(fresh) - (fresh.refunded ?? 0), 0);
    const refund = Math.min(-p.amount, Math.floor(paidLeft));
    if (refund > 0) {
      await refundOrder(fresh, refund, `#${fresh.code}: ${L.LABELS[p.toMethod]} costs less`, { session });
      settledBy = 'wallet_refund';
    }
    balance = -(-p.amount - refund);
    if (balance) settledBy = settledBy ?? 'cash_credit';
  }
  const adjustment = p.amount
    ? {
        leg: p.leg,
        reason: reason || `Changed to ${L.LABELS[p.toMethod]}`,
        fee: p.delta,
        gst: p.gst,
        amount: p.amount,
        settledBy,
        at: now,
      }
    : null;
  return { balance, adjustment };
}

/**
 * Saves the change and settles its money in one transaction. `changeId` is a
 * pending request being approved; without it the change is new and applies now.
 */
async function apply(order, p, { actor, changeId, reason }) {
  const methods = L.methodsOf(order);
  const now = new Date();
  const session = await mongoose.startSession();
  let saved;
  try {
    await session.withTransaction(async () => {
      const fresh = await Order.findById(order._id).session(session);
      const update = {
        // An order from before the choice gets both methods written down now.
        pickupMethod: p.leg === 'pickup' ? p.toMethod : methods.pickup,
        returnMethod: p.leg === 'return' ? p.toMethod : methods.ret,
        [p.leg === 'pickup' ? 'pickupDetails' : 'returnDetails']: newDetails(fresh, p),
      };
      if (p.leg === 'pickup') {
        update.pickupDay = p.day;
        update.pickupSlot = p.slot.id;
        // The return keeps its distance from the pickup.
        if (fresh.pickupDay && fresh.deliveryDay && p.day !== fresh.pickupDay) {
          const gap = Math.round((Date.parse(fresh.deliveryDay) - Date.parse(fresh.pickupDay)) / 86_400_000);
          update.deliveryDay = addDays(p.day, gap);
        }
      } else {
        update.returnSlot = p.slot.id;
        update.deliveryDay = p.day;
      }

      const { balance, adjustment } = await settleFeeAdjustment(fresh, p, { now, reason, session });
      const filter = { _id: order._id, cancelled: false, stage: fresh.stage };
      const push = {};
      if (adjustment) push.adjustments = adjustment;
      const decided = { status: 'applied', decidedAt: now, decidedBy: actor };
      if (changeId) {
        filter.changes = { $elemMatch: { _id: changeId, status: 'pending' } };
        for (const [key, value] of Object.entries(decided)) update[`changes.$.${key}`] = value;
      } else {
        push.changes = {
          leg: p.leg,
          fromMethod: p.fromMethod,
          toMethod: p.toMethod,
          slotId: p.slot.id,
          address: p.address ?? undefined,
          requestedBy: actor,
          feeBefore: p.feeBefore,
          feeAfter: p.feeAfter,
          amount: p.amount,
          reason,
          requestedAt: now,
          ...decided,
        };
      }
      saved = await Order.findOneAndUpdate(
        filter,
        { $set: update, ...(Object.keys(push).length && { $push: push }), ...(balance && { $inc: { balanceDue: balance } }) },
        { returnDocument: 'after', session },
      );
      if (!saved) throw new HttpError(409, 'This booking has just changed. Refresh and try again.');
    });
  } finally {
    await session.endSession();
  }
  await afterApply(saved, p, actor, Boolean(changeId));
  return saved;
}

/** Trips and assignment brought in line with the new methods. */
async function afterApply(order, p, actor, approved = false) {
  const { cancelJobs, newOtp } = __orders;
  const assignment = __assignment;
  const by = { actor: actor === 'customer' ? 'customer' : 'seller', note: 'Pickup or return method changed' };
  const changed = p.fromMethod !== p.toMethod;

  if (p.leg === 'pickup') {
    if (changed && p.toMethod === L.PICKUP.SELF) {
      // No driver goes to the customer any more.
      await cancelJobs(order.code, { type: 'pickup' }, by);
      await assignment.cancelFor(order.code, 'pickup');
      await Order.updateOne(
        { _id: order._id },
        { $unset: { assignment: 1 }, stage: STAGE.BOOKED, driver: null, driverName: '' },
      );
    } else if (changed && order.shop?.id) {
      await Order.updateOne(
        { _id: order._id, 'assignment.state': null },
        { assignment: { state: 'AWAITING_ESTIMATE', broadcastCount: 0 } },
      );
    } else if (!changed) {
      // Same driver leg at a new time: the seller's window may need to end sooner.
      await assignment.recalculate(await Order.findById(order._id), 'pickup');
    }
  } else if (changed && p.toMethod === L.RETURN.SELF) {
    await cancelJobs(order.code, { type: 'delivery' }, by);
    await assignment.cancelFor(order.code, 'delivery');
    const set = { shopDelivers: false };
    // Already ready: a fresh collection code, and the collection clock starts now.
    if (order.stage === STAGE.READY) Object.assign(set, { deliveryOtp: newOtp(), 'returnDetails.readyAt': new Date() });
    await Order.updateOne({ _id: order._id }, { $set: set, $unset: { returnAssignment: 1 } });
  } else if (changed) {
    if (order.stage === STAGE.READY && order.shop?.id) {
      await Order.updateOne(
        { _id: order._id, 'returnAssignment.state': null },
        { returnAssignment: { state: 'AWAITING_ESTIMATE', broadcastCount: 0 } },
      );
    }
  } else {
    await assignment.recalculate(await Order.findById(order._id), 'delivery');
  }
  // An approved request tells whoever asked; a direct change tells the shop.
  await assignment.logEvent(order.code, approved ? 'change_approved' : 'logistics_changed', {
    actorType: actor,
    leg: TRIP[p.leg],
    from: p.fromMethod,
    to: p.toMethod,
    note: p.amount ? `₹${p.amount}` : '',
  });
}

// ---------------------------------------------------------------- requests

/**
 * Asks for a change, or makes it at once when no approval is needed. A higher
 * fee is only accepted with `confirmAmount` equal to it, from the customer, or
 * from a shop whose proposal the customer then approves.
 */
async function request(order, actor, input, context = {}) {
  const p = await plan(order, actor, input, context);
  const reason = text(input?.reason).slice(0, 200);
  if (actor === 'seller' && reason.length < 3) throw new HttpError(400, 'Tell the customer why');
  if (actor === 'customer' && p.amount > 0 && Number(input?.confirmAmount) !== p.amount) {
    throw Object.assign(new HttpError(409, `This change costs ₹${p.amount} more. Confirm the amount to go ahead.`), {
      details: planView(p),
    });
  }

  if (!p.needsApproval) return { applied: true, order: await apply(order, p, { actor, reason }) };

  const saved = await Order.findOneAndUpdate(
    { _id: order._id, cancelled: false, 'changes.status': { $ne: 'pending' } },
    {
      $push: {
        changes: {
          leg: p.leg,
          fromMethod: p.fromMethod,
          toMethod: p.toMethod,
          slotId: p.slot.id,
          address: p.address ?? undefined,
          requestedBy: actor,
          feeBefore: p.feeBefore,
          feeAfter: p.feeAfter,
          amount: p.amount,
          reason,
        },
      },
    },
    { returnDocument: 'after' },
  );
  if (!saved) throw new HttpError(409, 'Another change is waiting for an answer.');
  await __assignment.logEvent(order.code, 'change_requested', {
    actorType: actor,
    leg: TRIP[p.leg],
    from: p.fromMethod,
    to: p.toMethod,
    note: reason,
  });
  return { applied: false, order: saved };
}

function findPending(order, changeId) {
  const change = mongoose.isValidObjectId(changeId) ? order.changes?.id(changeId) : null;
  if (!change) throw new HttpError(404, 'Change request not found');
  if (change.status !== 'pending') throw new HttpError(409, 'This request has already been answered');
  return change;
}

/** The other side approves or rejects a pending request. Approving re-checks it against today's rules. */
async function decide(order, actor, changeId, approve, { note = '', customer } = {}) {
  const change = findPending(order, changeId);
  if (PARTIES[change.requestedBy] !== actor) throw new HttpError(403, 'Only the other side can answer this request');

  if (!approve) {
    const saved = await Order.findOneAndUpdate(
      { _id: order._id, changes: { $elemMatch: { _id: change._id, status: 'pending' } } },
      {
        'changes.$.status': 'rejected',
        'changes.$.decidedAt': new Date(),
        'changes.$.decidedBy': actor,
        'changes.$.decisionNote': text(note).slice(0, 200),
      },
      { returnDocument: 'after' },
    );
    if (!saved) throw new HttpError(409, 'This request has already been answered');
    await __assignment.logEvent(order.code, 'change_rejected', {
      actorType: actor,
      leg: TRIP[change.leg],
      from: change.fromMethod,
      to: change.toMethod,
      note: text(note),
    });
    return saved;
  }

  // Planned again from the request, so it still fits what is offered now.
  const withoutPending = order.toObject();
  withoutPending.changes = withoutPending.changes.filter((c) => String(c._id) !== String(change._id));
  const shadow = Order.hydrate(withoutPending);
  const input = { leg: change.leg, method: change.toMethod, slot: change.slotId };
  const p = await plan(shadow, change.requestedBy, input, { customer: null });
  if (change.address?.line) {
    p.address = change.address.toObject?.() ?? change.address;
  }
  // The amount shown when it was asked is the most the customer pays.
  if (p.amount > (change.amount ?? 0)) {
    throw new HttpError(409, 'The fees have changed since this was asked. Ask for the change again.');
  }
  return apply(order, p, { actor, changeId: change._id, reason: change.reason });
}

/** The side that asked withdraws a pending request. */
async function withdraw(order, actor, changeId) {
  const change = findPending(order, changeId);
  if (change.requestedBy !== actor) throw new HttpError(403, 'Only who asked can withdraw this request');
  const saved = await Order.findOneAndUpdate(
    { _id: order._id, changes: { $elemMatch: { _id: change._id, status: 'pending' } } },
    { 'changes.$.status': 'cancelled', 'changes.$.decidedAt': new Date(), 'changes.$.decidedBy': actor },
    { returnDocument: 'after' },
  );
  if (!saved) throw new HttpError(409, 'This request has already been answered');
  return saved;
}

/** What a change would do, for the app to show before asking. */
async function preview(order, actor, input, context) {
  return planView(await plan(order, actor, input, context));
}

/**
 * Live options for the customer popup when laundry processing finishes:
 * driver delivery vs self-collection from the shop, with exact availability & fee delta.
 */
async function returnChoiceView(order, { customer, addressId } = {}) {
  const awaiting = !order.cancelled && order.stage === STAGE.READY && Boolean(order.returnDetails?.choicePending);
  const [settings, shop, zones] = await Promise.all([
    getSettings(),
    order.shop?.id ? Shop.findById(order.shop.id) : null,
    activeZones(),
  ]);
  const shopOptions = L.optionsFor(settings, shop, zones);
  const options = {};

  for (const method of [L.RETURN.SELLER, L.RETURN.SELF]) {
    const base = shopOptions[method];
    if (!base?.enabled) {
      options[method] = {
        method,
        label: L.LABELS[method],
        enabled: false,
        reason: base?.reason ?? 'Not available right now',
        fee: 0,
        amount: 0,
        day: null,
        slot: null,
        address: null,
        shopAddress: shop?.address ?? order.shop?.address ?? null,
      };
      continue;
    }
    try {
      const p = await planMethodForLeg(order, 'return', method, {
        settings,
        shop,
        zones,
        customer,
        addressId,
        allowOpenSlotFallback: true,
      });
      options[method] = {
        method,
        label: L.LABELS[method],
        enabled: true,
        reason: null,
        fee: p.feeAfter,
        feeBefore: p.feeBefore,
        amount: p.amount,
        day: p.day,
        slot: L.slotView(p.slot),
        address: p.address?.line ?? null,
        shopAddress: shop?.address ?? order.shop?.address ?? null,
      };
    } catch (err) {
      options[method] = {
        method,
        label: L.LABELS[method],
        enabled: false,
        reason: err.message,
        fee: 0,
        amount: 0,
        day: null,
        slot: null,
        address: null,
        shopAddress: shop?.address ?? order.shop?.address ?? null,
      };
    }
  }

  return {
    code: order.code,
    awaiting,
    preferredMethod: L.methodsOf(order).ret,
    shop: shop
      ? {
          id: shop.id,
          name: shop.name,
          address: shop.address,
          location: hasPoint(shop.location) ? { lat: shop.location.lat, lng: shop.location.lng } : null,
          open: shop.open && shop.status === 'approved',
          hours: L.hoursView(shop),
        }
      : order.shop?.name
        ? { id: order.shop.id ? String(order.shop.id) : null, name: order.shop.name, address: order.shop.address ?? null }
        : null,
    options,
  };
}

/**
 * Customer confirms either driver delivery or self-collection after the shop finishes washing.
 * Starts the corresponding flow (return driver assignment vs counter collection OTP + handback).
 */
async function confirmReturnChoice(order, customer, input = {}) {
  if (order.cancelled) throw new HttpError(409, 'This booking is cancelled');
  if (order.stage !== STAGE.READY) throw new HttpError(409, 'Return option can only be selected once laundry is ready');
  if (!order.returnDetails?.choicePending) {
    throw new HttpError(409, 'You have already selected how to receive this order.');
  }

  const method = text(input?.method);
  if (![L.RETURN.SELLER, L.RETURN.SELF].includes(method)) {
    throw new HttpError(400, 'Choose driver delivery or self-collection');
  }

  const [settings, shop, zones] = await Promise.all([
    getSettings(),
    order.shop?.id ? Shop.findById(order.shop.id) : null,
    activeZones(),
  ]);
  const p = await planMethodForLeg(order, 'return', method, {
    settings,
    shop,
    zones,
    customer,
    addressId: text(input?.addressId),
    slotInput: text(input?.slot),
    allowOpenSlotFallback: true,
  });

  if (p.amount > 0 && Number(input?.confirmAmount) !== p.amount) {
    throw Object.assign(new HttpError(409, `This option costs ₹${p.amount} more. Confirm the amount to go ahead.`), {
      details: planView({ ...p, needsApproval: false, approver: null }),
    });
  }

  const { cancelJobs, newOtp } = __orders;
  const methods = L.methodsOf(order);
  const now = new Date();
  const session = await mongoose.startSession();
  let saved;
  try {
    await session.withTransaction(async () => {
      const fresh = await Order.findById(order._id).session(session);
      const nextDetails = {
        ...newDetails(fresh, p),
        choicePending: false,
        choiceRequestedAt: fresh.returnDetails?.choiceRequestedAt ?? now,
        choiceConfirmedAt: now,
        ...(method === L.RETURN.SELF && { readyAt: now, reminderAt: undefined, missedAt: undefined }),
      };

      const set = {
        pickupMethod: methods.pickup,
        returnMethod: method,
        returnDetails: nextDetails,
        returnSlot: p.slot.id,
        deliveryDay: p.day,
        shopDelivers: false,
      };
      const unset = {};
      if (method === L.RETURN.SELF) {
        set.deliveryOtp = newOtp();
        unset.returnAssignment = 1;
      } else if (fresh.shop?.id) {
        set.returnAssignment = { state: 'AWAITING_ESTIMATE', broadcastCount: 0 };
      }

      const { balance, adjustment } = await settleFeeAdjustment(fresh, p, {
        now,
        reason: `Customer selected ${L.LABELS[method]}`,
        session,
      });

      const updateDoc = {
        $set: set,
        ...(Object.keys(unset).length && { $unset: unset }),
        ...(adjustment && { $push: { adjustments: adjustment } }),
        ...(balance && { $inc: { balanceDue: balance } }),
      };

      saved = await Order.findOneAndUpdate(
        { _id: order._id, cancelled: false, stage: STAGE.READY, 'returnDetails.choicePending': true },
        updateDoc,
        { returnDocument: 'after', session },
      );
      if (!saved) throw new HttpError(409, 'This booking has just changed. Refresh and try again.');
    });
  } finally {
    await session.endSession();
  }

  if (method === L.RETURN.SELF) {
    await cancelJobs(saved.code, { type: 'delivery' }, { actor: 'customer', note: 'Customer chose self-collection' });
    await __assignment.cancelFor(saved.code, 'delivery');
  }

  await __assignment.logEvent(saved.code, 'logistics_changed', {
    actorType: 'customer',
    leg: 'delivery',
    from: p.fromMethod,
    to: method,
    note: 'Return choice selected',
  });
  return saved;
}

export { pendingView, historyView, preview, request, decide, withdraw, whyLocked, returnChoiceView, confirmReturnChoice };
