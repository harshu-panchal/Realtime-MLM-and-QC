import express from 'express';
import { Customer } from '../../models/Customer.js';
import { Order } from '../../models/Order.js';
import { Commission, Withdrawal, WalletTransaction } from '../../models/Finance.js';
import { getSettings } from '../../models/Settings.js';
import { downline } from '../../services/network.js';
import { HttpError, text, parseWholeNumber } from '../../utils/http.js';

const DEFAULT_MIN_WITHDRAWAL = 100;
const LIST_LIMIT = 50;

const router = express.Router();

async function sum(Model, match) {
  const [row] = await Model.aggregate([
    { $match: match },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  return row?.total ?? 0;
}

async function wallet(customer) {
  const mine = { customer: customer._id };
  const [fresh, transactions, pendingCommission, requested, settings] = await Promise.all([
    Customer.findById(customer._id),
    WalletTransaction.find(mine).sort({ at: -1 }).limit(LIST_LIMIT),
    sum(Commission, { earner: customer._id, status: 'pending' }),
    sum(Withdrawal, { ...mine, status: 'pending' }),
    getSettings(),
  ]);
  return {
    balance: fresh.walletBalance,
    rewardBalance: fresh.rewardWalletBalance,
    // Money already asked for cannot be asked for again. Only reward (earned)
    // money can be withdrawn; deposited wallet money cannot.
    withdrawable: Math.max(fresh.rewardWalletBalance - requested, 0),
    requested,
    pendingCommission,
    minWithdrawal: settings.referral.minWithdrawal ?? DEFAULT_MIN_WITHDRAWAL,
    transactions: transactions.map(({ id, type, title, detail, amount, at }) => ({
      id,
      type,
      title,
      detail,
      amount,
      at,
    })),
  };
}

router.get('/wallet', async (req, res) => {
  res.json({ wallet: await wallet(req.customer) });
});

router.post('/wallet/withdrawals', async (req, res) => {
  const current = await wallet(req.customer);
  const amount = parseWholeNumber(req.body?.amount, {
    label: 'Amount',
    min: current.minWithdrawal,
    max: 1000000,
  });
  if (amount > current.withdrawable) {
    throw new HttpError(409, `You can withdraw up to ₹${current.withdrawable}`);
  }
  const upi = text(req.body?.upi);
  if (!/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(upi)) {
    throw new HttpError(400, 'Enter a valid UPI ID, like name@bank');
  }
  await Withdrawal.create({
    customer: req.customer._id,
    amount,
    payTo: { method: 'upi', account: upi },
    requestedAt: new Date(),
  });
  res.status(201).json({ wallet: await wallet(req.customer) });
});

router.get('/referrals', async (req, res) => {
  const { referral } = await getSettings();
  const { customer } = req;
  const [team, sponsor, earnedFrom, monthly] = await Promise.all([
    downline(customer._id, referral.levels.length),
    customer.sponsor ? Customer.findById(customer.sponsor).select('name') : null,
    Commission.aggregate([
      { $match: { earner: customer._id, status: 'approved' } },
      { $group: { _id: '$source', total: { $sum: '$amount' } } },
    ]),
    sum(Commission, {
      earner: customer._id,
      status: 'approved',
      approvedAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) },
    }),
  ]);
  const buyers = new Set(
    (await Order.distinct('customer', { customer: { $in: team.map((m) => m._id) }, cancelled: false })).map(
      String,
    ),
  );
  const earned = new Map(earnedFrom.map((row) => [String(row._id), row.total]));

  res.json({
    code: customer.referralCode,
    sponsorName: sponsor?.name ?? null,
    levels: referral.levels.length,
    totalEarned: earnedFrom.reduce((total, row) => total + row.total, 0),
    monthEarned: monthly,
    team: team.map((m) => ({
      id: String(m._id),
      name: m.name,
      level: m.level,
      joinedAt: m.joinedAt,
      hasOrder: buyers.has(String(m._id)),
      earned: earned.get(String(m._id)) ?? 0,
    })),
  });
});

export default router;
