const { Order, STAGE } = require('../models/Order');
const { nextNumber } = require('../models/Counter');
const { dayKey } = require('../utils/time');

/** India's financial year runs April to March, written like "26-27". */
function financialYear(day = dayKey()) {
  const year = Number(day.slice(2, 4));
  const start = Number(day.slice(5, 7)) >= 4 ? year : year - 1;
  const two = (n) => String((n + 100) % 100).padStart(2, '0');
  return `${two(start)}-${two(start + 1)}`;
}

/**
 * Numbers the tax invoice of a delivered order, once. Orders placed while GST
 * was off have no tax invoice.
 */
async function issueInvoice(order) {
  if (!order.gst?.enabled || order.cancelled || order.stage !== STAGE.DELIVERED) return;

  // Claiming first means two callers cannot use up two numbers.
  const claimed = await Order.findOneAndUpdate(
    { _id: order._id, invoice: null },
    { invoice: { issuedAt: new Date() } },
  );
  if (!claimed) return;

  const year = financialYear();
  const seq = await nextNumber(`invoice:${year}`);
  // GST allows invoice numbers of up to 16 characters.
  const number = `FF${year}/${String(seq).padStart(6, '0')}`;
  await Order.updateOne({ _id: order._id }, { 'invoice.number': number });
}

/** Everything printed on an invoice. */
function invoiceView(order) {
  return {
    number: order.invoice.number,
    issuedAt: order.invoice.issuedAt,
    orderCode: order.code,
    seller: order.gst.seller,
    buyer: {
      name: order.customerName,
      phone: order.phone,
      address: order.address,
      area: order.area,
    },
    items: order.items.map(({ name, qty, unit, price, amount }) => ({ name, qty, unit, price, amount })),
    service: order.service,
    ...billView(order),
  };
}

/** The money part of an order, as every app shows it. */
function billView(order) {
  const gst = order.gst?.toObject?.() ?? order.gst ?? { enabled: false };
  const discount = order.discount ?? 0;
  const walletDeduction = order.walletDeduction ?? order.payment?.walletPaid ?? 0;
  return {
    subtotal: order.subtotal,
    eligibleAmount: order.eligibleAmount || order.subtotal,
    discount,
    discountedServiceAmount: order.discountedServiceAmount ?? Math.max(0, order.subtotal - discount),
    offerCode: order.offerCode ?? '',
    offerName: order.offerSnapshot?.name ?? order.offerCode ?? '',
    offerSnapshot: order.offerSnapshot ?? null,
    platformFee: order.platformFee ?? 0,
    pickupFee: order.pickupFee ?? 0,
    pickupDiscount: order.pickupDiscount ?? 0,
    deliveryFee: order.deliveryFee ?? 0,
    deliveryDiscount: order.deliveryDiscount ?? 0,
    tax: order.tax,
    gst: { ...gst, seller: undefined },
    roundOff: order.roundOff ?? 0,
    total: order.total,
    walletDeduction,
    finalPayable: order.finalPayable ?? Math.max(0, order.total - walletDeduction),
    // Charges added or taken off after booking. The figures above are as booked.
    adjustments: (order.adjustments ?? []).map(({ leg, reason, fee, gst: tax, amount, settledBy, at }) => ({
      leg,
      reason,
      fee,
      gst: tax,
      amount,
      settledBy,
      at,
    })),
    balanceDue: order.balanceDue ?? 0,
  };
}

module.exports = { financialYear, issueInvoice, invoiceView, billView };
