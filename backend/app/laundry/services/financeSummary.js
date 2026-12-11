import { Order } from '../models/Order.js';
import { Commission, Refund } from '../models/Finance.js';
import { DriverPayout } from '../models/DriverPayout.js';
import { tripTotals } from './driverEarnings.js';
import { round2 } from './billing.js';

const field = (name) => ({ $ifNull: [`$${name}`, 0] });

async function sum(Model, match, name) {
  const [row] = await Model.aggregate([
    { $match: match },
    { $group: { _id: null, total: { $sum: `$${name}` } } },
  ]);
  return round2(row?.total ?? 0);
}

/**
 * The money picture for a date range. Orders count on the day they were
 * delivered and driver pay on the day the trip was completed.
 */
async function financeSummary(range) {
  // Only orders billed with GST have a split to report.
  const gstOnly = (name) => ({ $cond: [{ $eq: ['$gst.enabled', true] }, field(name), 0] });

  const [[orders], [trips], referral, refunds, paidOut] = await Promise.all([
    Order.aggregate([
      { $match: { deliveredAt: range, cancelled: false } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          serviceSales: { $sum: { $subtract: ['$subtotal', field('discount')] } },
          discounts: { $sum: field('discount') },
          platformFees: { $sum: field('platformFee') },
          deliveryFees: { $sum: field('deliveryFee') },
          cgst: { $sum: { $add: [gstOnly('gst.serviceCgst'), gstOnly('gst.feeCgst')] } },
          sgst: { $sum: { $add: [gstOnly('gst.serviceSgst'), gstOnly('gst.feeSgst')] } },
          billed: { $sum: '$total' },
        },
      },
    ]),
    tripTotals({ closedAt: range }),
    sum(Commission, { status: 'approved', approvedAt: range }, 'amount'),
    sum(Refund, { at: range }, 'amount'),
    sum(DriverPayout, { at: range }, 'amount'),
  ]);

  const o = (name) => round2(orders?.[name] ?? 0);
  const d = (name) => trips?.[name] ?? 0;
  const orderGst = round2(o('cgst') + o('sgst'));

  return {
    orders: {
      count: orders?.count ?? 0,
      serviceSales: o('serviceSales'),
      discounts: o('discounts'),
      platformFees: o('platformFees'),
      deliveryFees: o('deliveryFees'),
      cgst: o('cgst'),
      sgst: o('sgst'),
      billed: o('billed'),
    },
    drivers: {
      trips: d('jobs'),
      gross: d('gross'),
      commission: d('commission'),
      commissionGst: d('commissionGst'),
      net: d('net'),
      paidOut,
    },
    gst: {
      onOrders: orderGst,
      onCommission: d('commissionGst'),
      total: round2(orderGst + d('commissionGst')),
    },
    referralCommission: referral,
    refunds,
  };
}

export { financeSummary };
