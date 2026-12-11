import express from 'express';
import { Customer } from '../../models/Customer.js';
import { Order } from '../../models/Order.js';
import { Commission, WalletTransaction } from '../../models/Finance.js';
import { getSettings } from '../../models/Settings.js';
import { downline } from '../../services/network.js';
import { getBalance, getBalances } from '../../services/wallet.js';
import { contains, pageLimit, requireId } from '../../utils/query.js';
import { HttpError, text } from '../../utils/http.js';

const router = express.Router();

async function orderCounts(ids) {
  const rows = await Order.aggregate([
    { $match: { customer: { $in: ids }, cancelled: false } },
    { $group: { _id: '$customer', count: { $sum: 1 } } },
  ]);
  const map = new Map(rows.map((row) => [String(row._id), row.count]));
  return (id) => map.get(String(id)) ?? 0;
}

const summary = (customer, ordersFor, walletBalance) => ({
  id: customer.id,
  name: customer.name,
  phone: customer.phone,
  referralCode: customer.referralCode,
  sponsorName: customer.sponsor?.name ?? 'Company',
  orders: ordersFor(customer._id),
  walletBalance,
  status: customer.status,
});

router.get('/', async (req, res) => {
  const filter = {};
  const q = text(req.query.q);
  if (q) {
    const match = contains(q);
    const digits = q.replace(/[\s+-]/g, '');
    filter.$or = [{ name: match }, { referralCode: match }];
    if (/^\d{4,}$/.test(digits)) filter.$or.push({ phone: contains(digits) });
  }

  const [customers, total] = await Promise.all([
    Customer.find(filter).sort({ joinedAt: 1 }).limit(pageLimit(req.query.limit)).populate('sponsor', 'name'),
    Customer.countDocuments(filter),
  ]);
  const [ordersFor, balances] = await Promise.all([
    orderCounts(customers.map((c) => c._id)),
    getBalances(customers.map((c) => c._id)),
  ]);
  res.json({
    customers: customers.map((c) => summary(c, ordersFor, balances.get(String(c._id)) ?? 0)),
    total,
  });
});

async function findCustomer(id) {
  const customer = await Customer.findById(requireId(id, 'Customer')).populate('sponsor', 'name');
  if (!customer) throw new HttpError(404, 'Customer not found');
  return customer;
}

async function detail(customer) {
  const { referral } = await getSettings();
  const [ordersFor, team, earned, walletBalance] = await Promise.all([
    orderCounts([customer._id]),
    downline(customer._id, referral.levels.length),
    Commission.aggregate([
      { $match: { earner: customer._id, status: 'approved' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]),
    getBalance(customer._id),
  ]);
  return {
    ...summary(customer, ordersFor, walletBalance),
    direct: team.filter((member) => member.level === 1).length,
    team: team.length,
    earned: earned[0]?.total ?? 0,
  };
}

router.get('/:id', async (req, res) => {
  res.json({ customer: await detail(await findCustomer(req.params.id)) });
});

router.get('/:id/transactions', async (req, res) => {
  const customer = await findCustomer(req.params.id);
  const rows = await WalletTransaction.find({ customer: customer._id }).sort({ at: -1 }).limit(50);
  res.json({
    transactions: rows.map(({ id, type, title, detail: note, amount, at }) => ({
      id,
      type,
      title,
      detail: note,
      amount,
      at,
    })),
  });
});

router.post('/:id/status', async (req, res) => {
  const status = text(req.body?.status);
  if (!['active', 'blocked'].includes(status)) throw new HttpError(400, 'Invalid status');
  const customer = await findCustomer(req.params.id);
  customer.status = status;
  await customer.save();
  res.json({ customer: await detail(customer) });
});

export default router;
