import { Customer } from '../models/Customer.js';
import { WalletTransaction } from '../models/Finance.js';
import { HttpError } from '../utils/http.js';
import MainUser from '../../models/customer.js';
import MainWallet from '../../models/wallet.js';
import { creditWallet, debitWallet, getCustomerBalance } from '../../services/finance/walletService.js';
import { OWNER_TYPE } from '../../constants/finance.js';
import { normalizePhoneNumber } from '../../utils/phone.js';
import { roundCurrency } from '../../utils/money.js';

/**
 * Laundry customers share the exact same wallet as Quick Commerce and
 * E-commerce: the canonical Wallet({ownerType:"CUSTOMER"}) keyed by the main
 * app's User, matched to this laundry customer by the phone number that
 * signed them in (see routes/laundryGatewayRoutes.js -> mainAppCustomer).
 * `LaundryCustomer.walletBalance` is legacy and no longer the source of
 * truth for money; it is kept only so old records/scripts don't break.
 */
async function resolveMainUserId(laundryCustomerId, { session } = {}) {
  const laundryCustomer = await Customer.findById(laundryCustomerId)
    .select('phone')
    .session(session ?? null);
  if (!laundryCustomer) throw new HttpError(404, 'Customer not found');

  const phone = normalizePhoneNumber(laundryCustomer.phone);
  const mainUser = await MainUser.findOne({ verifiedPhone: phone })
    .select('_id')
    .session(session ?? null);
  if (!mainUser) throw new HttpError(409, 'Log out and log in again to use the wallet.');
  return mainUser._id;
}

/** Adds (or, with a negative amount, removes) money. A balance never goes below zero. */
async function moveMoney(customerId, { type, title, detail = '', amount }, { session } = {}) {
  const ownerId = await resolveMainUserId(customerId, { session });
  const magnitude = roundCurrency(Math.abs(amount));

  let after;
  if (magnitude > 0) {
    const shared = { ownerType: OWNER_TYPE.CUSTOMER, ownerId, amount: magnitude, session, ledgerDescription: title, ledgerReference: detail };
    if (amount < 0) {
      try {
        ({ after } = await debitWallet(shared));
      } catch {
        throw new HttpError(409, 'The wallet balance is too low');
      }
    } else {
      ({ after } = await creditWallet(shared));
    }
  } else {
    after = await getCustomerBalance(ownerId, { session });
  }

  // Kept so the laundry side of the unified transaction history (what was bought,
  // which order, etc.) still has its own detailed ledger row.
  const tx = new WalletTransaction({ customer: customerId, type, title, detail, amount, at: new Date() });
  await tx.save({ session });

  return { walletBalance: after };
}

/** The shared wallet balance for one laundry customer. 0 if no main account is matched (read-only; never throws). */
async function getBalance(customerId, { session } = {}) {
  try {
    const ownerId = await resolveMainUserId(customerId, { session });
    return await getCustomerBalance(ownerId, { session });
  } catch {
    return 0;
  }
}

/** The shared wallet balance for many laundry customers at once, in two bulk queries. For admin lists/reports. */
async function getBalances(customerIds) {
  const ids = [...new Set(customerIds.map(String))];
  const result = new Map(ids.map((id) => [id, 0]));
  if (!ids.length) return result;

  const laundryCustomers = await Customer.find({ _id: { $in: ids } }).select('phone').lean();
  const phones = [...new Set(laundryCustomers.map((c) => normalizePhoneNumber(c.phone)))];
  const mainUsers = await MainUser.find({ verifiedPhone: { $in: phones } })
    .select('verifiedPhone walletBalance')
    .lean();
  const userByPhone = new Map(mainUsers.map((u) => [u.verifiedPhone, u]));

  const userIds = mainUsers.map((u) => u._id);
  const wallets = userIds.length
    ? await MainWallet.find({ ownerType: OWNER_TYPE.CUSTOMER, ownerId: { $in: userIds } })
        .select('ownerId availableBalance')
        .lean()
    : [];
  const walletByUserId = new Map(wallets.map((w) => [String(w.ownerId), w.availableBalance]));

  for (const lc of laundryCustomers) {
    const user = userByPhone.get(normalizePhoneNumber(lc.phone));
    if (!user) continue;
    const balance = walletByUserId.has(String(user._id)) ? walletByUserId.get(String(user._id)) : user.walletBalance || 0;
    result.set(String(lc._id), roundCurrency(balance));
  }
  return result;
}

export { moveMoney, getBalance, getBalances };
