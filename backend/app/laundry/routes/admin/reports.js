import express from 'express';
import { Order, STAGES } from '../../models/Order.js';
import { Job } from '../../models/Job.js';
import { Driver } from '../../models/Driver.js';
import { Customer } from '../../models/Customer.js';
import { Commission, Refund, Withdrawal } from '../../models/Finance.js';
import { OfferRedemption } from '../../models/OfferRedemption.js';
import { SellerDriverPayout } from '../../models/SellerDriverPayout.js';
import { driverStats } from '../../services/driverStats.js';
import { getBalances } from '../../services/wallet.js';
import { dateRange } from '../../utils/query.js';
import { TIME_ZONE, dayKey } from '../../utils/time.js';
import { toCsv } from '../../utils/csv.js';
import { round2 } from '../../services/billing.js';
import { HttpError } from '../../utils/http.js';

const router = express.Router();

const day = (date) => (date ? dayKey(date) : '');
const status = (order) => (order.cancelled ? 'Cancelled' : STAGES[order.stage]);

const REPORTS = {
  async users(range) {
    const rows = await Customer.find({ joinedAt: range }).sort({ joinedAt: 1 }).populate('sponsor', 'name');
    const balances = await getBalances(rows.map((c) => c._id));
    return [
      ['Joined', 'Name', 'Phone', 'Referral code', 'Sponsor', 'Account', 'Wallet'],
      ...rows.map((c) => [
        day(c.joinedAt),
        c.name,
        c.phone,
        c.referralCode,
        c.sponsor?.name ?? 'Company',
        c.status,
        balances.get(String(c._id)) ?? 0,
      ]),
    ];
  },

  async drivers(range) {
    const [drivers, jobs, statsFor] = await Promise.all([
      Driver.find().sort({ name: 1 }),
      Job.aggregate([
        { $match: { status: { $in: ['done', 'missed', 'declined'] }, closedAt: range } },
        {
          $group: {
            _id: { driver: '$driver', status: '$status' },
            count: { $sum: 1 },
            onTime: { $sum: { $cond: [{ $eq: ['$onTime', true] }, 1, 0] } },
          },
        },
      ]),
      driverStats(),
    ]);
    const find = (id, kind) =>
      jobs.find((row) => String(row._id.driver) === id && row._id.status === kind);

    return [
      ['Driver', 'Phone', 'Account', 'Jobs done', 'On time %', 'Missed', 'Declined', 'Cash held now'],
      ...drivers.map((driver) => {
        const done = find(driver.id, 'done');
        return [
          driver.name,
          driver.phone,
          driver.status,
          done?.count ?? 0,
          done ? Math.round((done.onTime / done.count) * 100) : '',
          find(driver.id, 'missed')?.count ?? 0,
          find(driver.id, 'declined')?.count ?? 0,
          statsFor(driver._id).cashHeld,
        ];
      }),
    ];
  },

  async orders(range) {
    const rows = await Order.find({ placedAt: range }).sort({ placedAt: 1 });
    return [
      ['Date', 'Order', 'Customer', 'Area', 'Zone', 'Service', 'Pieces', 'Total', 'Status', 'Driver'],
      ...rows.map((o) => [
        day(o.placedAt),
        o.code,
        o.customerName,
        o.area,
        o.zone?.name ?? (o.outsideZone ? 'Outside zones' : ''),
        o.service,
        o.pieces,
        o.total,
        status(o),
        o.driverName,
      ]),
    ];
  },

  async revenue(range) {
    const rows = await Order.aggregate([
      { $match: { placedAt: range, cancelled: false } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$placedAt', timezone: TIME_ZONE } },
          orders: { $sum: 1 },
          sales: { $sum: '$subtotal' },
          discount: { $sum: '$discount' },
          platformFee: { $sum: { $ifNull: ['$platformFee', 0] } },
          deliveryFee: { $sum: { $ifNull: ['$deliveryFee', 0] } },
          tax: { $sum: '$tax' },
          total: { $sum: '$total' },
        },
      },
      { $sort: { _id: 1 } },
    ]);
    return [
      ['Date', 'Orders', 'Sales', 'Discounts', 'Platform fees', 'Delivery fees', 'Tax', 'Total'],
      ...rows.map((r) => [
        r._id,
        r.orders,
        r.sales,
        r.discount,
        round2(r.platformFee),
        round2(r.deliveryFee),
        round2(r.tax),
        r.total,
      ]),
    ];
  },

  /** One row per tax invoice, by the date it was issued. */
  async gst(range) {
    const rows = await Order.find({ 'invoice.issuedAt': range }).sort({ 'invoice.issuedAt': 1 });
    return [
      [
        'Invoice date', 'Invoice no.', 'Order', 'Customer', 'Seller GSTIN', 'SAC',
        'Service value', 'Service GST %', 'Service CGST', 'Service SGST',
        'Fee value', 'Fee GST %', 'Fee CGST', 'Fee SGST',
        'Total GST', 'Round off', 'Invoice total', 'Refunded',
      ],
      ...rows.map((o) => [
        day(o.invoice.issuedAt),
        o.invoice.number,
        o.code,
        o.customerName,
        o.gst.seller?.gstin,
        o.gst.sac,
        o.gst.serviceTaxable,
        o.gst.serviceRate,
        o.gst.serviceCgst,
        o.gst.serviceSgst,
        o.gst.feeTaxable,
        o.gst.feeRate,
        o.gst.feeCgst,
        o.gst.feeSgst,
        o.tax,
        o.roundOff,
        o.total,
        o.refunded,
      ]),
    ];
  },

  /** One row per completed trip, with the commission and GST deducted. */
  async earnings(range) {
    const rows = await Job.find({ status: 'done', closedAt: range })
      .sort({ closedAt: 1 })
      .populate('driver', 'name phone');
    return [
      [
        'Date', 'Driver', 'Phone', 'Order', 'Trip', 'Distance (km)', 'Rate per km', 'Trip fee',
        'Commission %', 'Commission',
        'GST on commission', 'Driver receives', 'Paid out',
      ],
      ...rows.map((job) => {
        const pay = job.payBreakdown();
        return [
          day(job.closedAt),
          job.driver?.name,
          job.driver?.phone,
          job.orderId,
          job.type,
          pay.distanceKm,
          pay.perKm || '',
          pay.gross,
          pay.commissionRate,
          pay.commission,
          pay.commissionGst,
          pay.net,
          job.payoutId ? 'Yes' : 'No',
        ];
      }),
    ];
  },

  async payments(range) {
    const [orders, refunds] = await Promise.all([
      Order.find({ placedAt: range }).sort({ placedAt: 1 }),
      Refund.find({ at: range }).sort({ at: 1 }).populate('customer', 'name'),
    ]);
    return [
      ['Date', 'Type', 'Order', 'Customer', 'Method', 'Amount', 'Paid'],
      ...orders.map((o) => [
        day(o.placedAt),
        'Payment',
        o.code,
        o.customerName,
        o.payment.method,
        o.total,
        o.payment.paid ? 'Yes' : 'No',
      ]),
      ...refunds.map((r) => [
        day(r.at),
        'Refund',
        r.orderCode,
        r.customer?.name,
        'wallet',
        -r.amount,
        'Yes',
      ]),
    ];
  },

  async mlm(range) {
    const rows = await Commission.find({ createdAt: range })
      .sort({ createdAt: 1 })
      .populate('earner source', 'name');
    return [
      ['Date', 'Earner', 'From member', 'Level', 'Order', 'Commission', 'Status'],
      ...rows.map((c) => [
        day(c.createdAt),
        c.earner?.name,
        c.source?.name,
        c.level,
        c.orderCode,
        c.amount,
        c.status,
      ]),
    ];
  },

  async payouts(range) {
    const rows = await Withdrawal.find({ requestedAt: range })
      .sort({ requestedAt: 1 })
      .populate('customer', 'name');
    return [
      ['Requested', 'Decided', 'Member', 'Amount', 'Method', 'Account', 'Status'],
      ...rows.map((w) => [
        day(w.requestedAt),
        day(w.decidedAt),
        w.customer?.name,
        w.amount,
        w.payTo.method,
        w.payTo.account,
        w.status,
      ]),
    ];
  },

  /**
   * What each shop owes its own personal drivers, settled or still pending —
   * for dispute audit only; the admin never pays or sets this, see
   * services/sellerDriverPayout and services/shopEarnings.onlineDriverPayoutsByOrder.
   */
  async sellerDriverPayouts(range) {
    const rows = await SellerDriverPayout.find({ createdAt: range })
      .sort({ createdAt: 1 })
      .populate('shop', 'name')
      .populate('driver', 'name phone');
    return [
      ['Date', 'Shop', 'Driver', 'Phone', 'Order', 'Leg', 'Source', 'Amount', 'Status', 'Settled'],
      ...rows.map((r) => [
        day(r.createdAt),
        r.shop?.name,
        r.driver?.name,
        r.driver?.phone,
        r.orderId,
        r.leg,
        r.source,
        r.amount,
        r.status,
        day(r.settledAt),
      ]),
    ];
  },

  async offers(range) {
    const rows = await OfferRedemption.find({ createdAt: range })
      .sort({ createdAt: 1 })
      .populate('customer', 'name phone');
    return [
      [
        'Date', 'Order', 'Customer', 'Offer', 'Code', 'Type',
        'Subtotal', 'Eligible amount', 'Discount', 'Final payable', 'Payment', 'Status',
      ],
      ...rows.map((r) => [
        day(r.createdAt),
        r.orderCode || 'Pending',
        r.customer?.name,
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
  },
};

router.get('/:type', async (req, res) => {
  const { type } = req.params;
  if (!Object.hasOwn(REPORTS, type)) throw new HttpError(404, 'Unknown report');
  const { from, to, range } = dateRange(req.query);
  const rows = await REPORTS[type](range);

  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="freshfold-${type}-${from}-to-${to}.csv"`,
    'Cache-Control': 'private, no-store',
  });
  res.send(toCsv(rows));
});

export default router;
