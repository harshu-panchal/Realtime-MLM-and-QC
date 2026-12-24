import { Order } from '../models/Order.js';
import { Commission, Refund } from '../models/Finance.js';
import { DriverPayout } from '../models/DriverPayout.js';
import { tripTotals } from './driverEarnings.js';
import { round2 } from './billing.js';
import { ShopPayout } from '../models/ShopPayout.js';
import { Driver } from '../models/Driver.js';
import { DriverOnboardingDeposit, DEPOSIT_STATUS } from '../models/DriverOnboardingDeposit.js';
import { owedOrders, totals as shopTotals } from './shopEarnings.js';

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

/**
 * All-time platform earnings from laundry shops and drivers, for the main
 * admin wallet (and through it the MLM pool's generated IDs). Commission is
 * counted without its GST, which is tax, not earning. Laundry has no seller
 * onboarding fee, seller subscription or driver subscription, so those are 0.
 */
async function platformEarningTotals() {
  const [settledShopCommission, unsettledShopOrders, [trips], depositFees, otherPaidFees] = await Promise.all([
    sum(ShopPayout, {}, 'commission'),
    owedOrders({}),
    tripTotals({}),
    // Onboarding fee paid by bank transfer: the approved deposit stays even if the driver is removed.
    sum(DriverOnboardingDeposit, { status: DEPOSIT_STATUS.APPROVED }, 'amount'),
    // Onboarding fee marked paid any other way.
    sum(Driver, { 'onboardingPayment.status': 'paid', 'onboardingPayment.reference': { $not: /^Deposit / } }, 'onboardingPayment.amount'),
  ]);
  const unsettled = await shopTotals(unsettledShopOrders);

  return {
    laundrySellerOnboardingTotal: 0,
    laundrySellerSubscriptionTotal: 0,
    laundrySellerCommissionTotal: round2(settledShopCommission + unsettled.commission),
    laundryDriverOnboardingTotal: round2(depositFees + otherPaidFees),
    laundryDriverSubscriptionTotal: 0,
    laundryDriverCommissionTotal: round2(trips?.commission ?? 0),
  };
}

export { financeSummary, platformEarningTotals };
