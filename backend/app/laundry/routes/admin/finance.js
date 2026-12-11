import express from 'express';
import { Order } from '../../models/Order.js';
import { Driver } from '../../models/Driver.js';
import { Withdrawal, Commission, Refund } from '../../models/Finance.js';
import { DriverPayout } from '../../models/DriverPayout.js';
import { driverStats } from '../../services/driverStats.js';
import { moveMoney, getBalances } from '../../services/wallet.js';
import { unpaidByDriver, payDriver, approvePayoutRequest, rejectPayoutRequest } from '../../services/driverEarnings.js';
import { owedByDriver, confirmRemittance, rejectRemittance } from '../../services/driverRemittance.js';
import { DriverPayoutRequest } from '../../models/DriverPayoutRequest.js';
import { DriverRemittance } from '../../models/DriverRemittance.js';
import { financeSummary } from '../../services/financeSummary.js';
import { periodStarts, dateRange, requireId } from '../../utils/query.js';
import { HttpError, text, parseOptionalExpected } from '../../utils/http.js';

const LIST_LIMIT = 100;

const router = express.Router();

async function sum(Model, match, field) {
  const [row] = await Model.aggregate([
    { $match: match },
    { $group: { _id: null, total: { $sum: `$${field}` } } },
  ]);
  return row?.total ?? 0;
}

const withdrawalRow = (w, balances) => ({
  id: w.id,
  memberName: w.customer?.name ?? 'Removed member',
  amount: w.amount,
  walletBalance: w.customer ? balances.get(String(w.customer._id)) ?? 0 : 0,
  payTo: { method: w.payTo.method, account: w.payTo.account },
  status: w.status,
  requestedAt: w.requestedAt,
  decidedAt: w.decidedAt ?? null,
});

/** Sales, fees, GST and payouts between two days. */
router.get('/summary', async (req, res) => {
  const { from, to, range } = dateRange(req.query);
  res.json({ from, to, ...(await financeSummary(range)) });
});

router.get('/driver-earnings', async (_req, res) => {
  const [drivers, owed, payouts, statsFor] = await Promise.all([
    Driver.find().sort({ name: 1 }),
    unpaidByDriver(),
    DriverPayout.find().sort({ at: -1 }).limit(LIST_LIMIT).populate('driver', 'name'),
    driverStats(),
  ]);

  res.json({
    owed: drivers
      .filter((driver) => owed.get(driver.id)?.amount > 0)
      .map((driver) => ({
        id: driver.id,
        name: driver.name,
        ...owed.get(driver.id),
        _id: undefined,
        cashHeld: statsFor(driver._id).cashHeld,
      }))
      .sort((a, b) => b.amount - a.amount),
    payouts: payouts.map((p) => ({
      id: p.id,
      driverName: p.driver?.name ?? 'Removed driver',
      jobs: p.jobs,
      gross: p.gross,
      commission: p.commission,
      commissionGst: p.commissionGst,
      incentives: p.incentives,
      amount: p.amount,
      reference: p.reference,
      paidBy: p.paidBy,
      at: p.at,
    })),
  });
});

router.post('/drivers/:id/payout', async (req, res) => {
  const driver = await Driver.findById(requireId(req.params.id, 'Driver'));
  if (!driver) throw new HttpError(404, 'Driver not found');
  const reference = text(req.body?.reference);
  if (reference.length < 3 || reference.length > 60) {
    throw new HttpError(400, 'Enter the payment reference (3 to 60 characters)');
  }
  const expected = Number(req.body?.expected);
  if (!Number.isFinite(expected)) throw new HttpError(400, 'Invalid request');

  await payDriver(driver, { expected, reference, paidBy: req.admin.email });
  res.status(201).json({ ok: true });
});

router.get('/driver-payout-requests', async (_req, res) => {
  const [requests, owed] = await Promise.all([
    DriverPayoutRequest.find({ status: 'pending' }).sort({ requestedAt: 1 }).populate('driver', 'name'),
    unpaidByDriver(),
  ]);
  res.json(
    requests.map((r) => {
      const current = r.driver ? owed.get(String(r.driver._id)) : null;
      return {
        id: r.id,
        driverId: r.driver?.id,
        driverName: r.driver?.name ?? 'Removed driver',
        requestedAmount: r.amount,
        requestedJobs: r.jobs,
        amount: current?.amount ?? 0,
        jobs: current?.jobs ?? 0,
        requestedAt: r.requestedAt,
      };
    }),
  );
});

router.post('/driver-payout-requests/:id/approve', async (req, res) => {
  const request = await DriverPayoutRequest.findOne({ _id: requireId(req.params.id, 'Request'), status: 'pending' });
  if (!request) throw new HttpError(409, 'This request has already been decided');
  const expected = parseOptionalExpected(req.body?.expected);
  const payout = await approvePayoutRequest(request, { paidBy: req.admin.email, expected });
  res.json({ ok: true, payout: { id: payout.id, amount: payout.amount, jobs: payout.jobs } });
});

router.post('/driver-payout-requests/:id/reject', async (req, res) => {
  const request = await DriverPayoutRequest.findOne({ _id: requireId(req.params.id, 'Request'), status: 'pending' });
  if (!request) throw new HttpError(409, 'This request has already been decided');
  await rejectPayoutRequest(request, { decidedBy: req.admin.email });
  res.json({ ok: true });
});

/** COD cash a broadcast driver reports having paid the admin, awaiting review. */
router.get('/driver-remittances', async (_req, res) => {
  const requests = await DriverRemittance.find({ status: 'pending' })
    .sort({ requestedAt: 1 })
    .populate('driver', 'name');
  const owed = await Promise.all(requests.map((r) => (r.driver ? owedByDriver(r.driver) : null)));
  res.json(
    requests.map((r, i) => ({
      id: r.id,
      driverId: r.driver?.id,
      driverName: r.driver?.name ?? 'Removed driver',
      requestedAmount: r.amount,
      requestedJobs: r.jobs,
      amount: owed[i]?.amount ?? 0,
      jobs: owed[i]?.jobs ?? 0,
      reference: r.reference,
      requestedAt: r.requestedAt,
    })),
  );
});

router.post('/driver-remittances/:id/confirm', async (req, res) => {
  const request = await DriverRemittance.findOne({ _id: requireId(req.params.id, 'Remittance'), status: 'pending' });
  if (!request) throw new HttpError(409, 'This remittance has already been decided');
  const expected = parseOptionalExpected(req.body?.expected);
  const confirmed = await confirmRemittance(request, { decidedBy: req.admin.email, expected });
  res.json({ ok: true, amount: confirmed.amount, jobs: confirmed.jobs });
});

router.post('/driver-remittances/:id/reject', async (req, res) => {
  const request = await DriverRemittance.findOne({ _id: requireId(req.params.id, 'Remittance'), status: 'pending' });
  if (!request) throw new HttpError(409, 'This remittance has already been decided');
  await rejectRemittance(request, { decidedBy: req.admin.email });
  res.json({ ok: true });
});

router.get('/', async (_req, res) => {
  const { monthStart } = periodStarts();
  const [online, refunds, pendingTotal, pending, payouts, payments, commissions, drivers, statsFor] =
    await Promise.all([
      sum(
        Order,
        { 'payment.method': { $ne: 'cod' }, 'payment.paid': true, placedAt: { $gte: monthStart } },
        'total',
      ),
      sum(Refund, { at: { $gte: monthStart } }, 'amount'),
      sum(Withdrawal, { status: 'pending' }, 'amount'),
      Withdrawal.find({ status: 'pending' })
        .sort({ requestedAt: -1 })
        .limit(LIST_LIMIT)
        .populate('customer', 'name walletBalance'),
      Withdrawal.find({ status: { $ne: 'pending' } })
        .sort({ decidedAt: -1 })
        .limit(LIST_LIMIT)
        .populate('customer', 'name walletBalance'),
      Order.find().sort({ placedAt: -1 }).limit(LIST_LIMIT),
      Commission.find().sort({ createdAt: -1 }).limit(LIST_LIMIT).populate('earner source', 'name'),
      Driver.find().sort({ name: 1 }),
      driverStats(),
    ]);

  const cashHolders = drivers
    .map((driver) => {
      const stats = statsFor(driver._id);
      return { id: driver.id, name: driver.name, amount: stats.cashHeld, orders: stats.cashOrders };
    })
    .filter((driver) => driver.amount > 0)
    .sort((a, b) => b.amount - a.amount);

  const balances = await getBalances(
    [...pending, ...payouts].filter((w) => w.customer).map((w) => w.customer._id),
  );

  res.json({
    stats: {
      online,
      codWithDrivers: cashHolders.reduce((total, d) => total + d.amount, 0),
      refunds,
      pendingWithdrawals: pendingTotal,
    },
    withdrawals: pending.map((w) => withdrawalRow(w, balances)),
    payouts: payouts.map((w) => withdrawalRow(w, balances)),
    cashHolders,
    payments: payments.map((o) => ({
      code: o.code,
      customerName: o.customerName,
      method: o.payment.method,
      amount: o.total,
      paid: o.payment.paid,
      refunded: o.refunded,
      cancelled: o.cancelled,
      placedAt: o.placedAt,
    })),
    commissions: commissions.map((c) => ({
      id: c.id,
      earnerName: c.earner?.name ?? 'Removed member',
      sourceName: c.source?.name ?? 'Removed member',
      level: c.level,
      orderCode: c.orderCode,
      amount: c.amount,
      status: c.status,
      createdAt: c.createdAt,
    })),
  });
});

/** Moves a pending request to its decision, so it can only be decided once. */
async function decide(id, status) {
  const withdrawal = await Withdrawal.findOneAndUpdate(
    { _id: requireId(id, 'Request'), status: 'pending' },
    { status, decidedAt: new Date() },
    { returnDocument: 'after' },
  );
  if (!withdrawal) throw new HttpError(409, 'This request has already been decided');
  return withdrawal;
}

router.post('/withdrawals/:id/approve', async (req, res) => {
  const withdrawal = await decide(req.params.id, 'approved');
  try {
    await moveMoney(withdrawal.customer, {
      type: 'spent',
      title: 'Withdrawal paid',
      detail: `To ${withdrawal.payTo.method === 'upi' ? 'UPI' : 'bank'}`,
      amount: -withdrawal.amount,
    });
  } catch (err) {
    await Withdrawal.updateOne({ _id: withdrawal._id }, { status: 'pending', $unset: { decidedAt: 1 } });
    throw err;
  }
  res.json({ ok: true });
});

router.post('/withdrawals/:id/reject', async (req, res) => {
  await decide(req.params.id, 'rejected');
  res.json({ ok: true });
});

export default router;
