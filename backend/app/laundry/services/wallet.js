import { Customer } from '../models/Customer.js';
import { WalletTransaction } from '../models/Finance.js';
import { HttpError } from '../utils/http.js';

/**
 * Adds (or, with a negative amount, removes) money. A balance never goes below
 * zero. Pass `field: 'rewardWalletBalance'` to move the reward wallet instead
 * of the main wallet.
 */
async function moveMoney(customerId, { type, title, detail = '', amount, field = 'walletBalance' }, { session } = {}) {
  const filter = { _id: customerId };
  if (amount < 0) filter[field] = { $gte: -amount };

  const customer = await Customer.findOneAndUpdate(
    filter,
    { $inc: { [field]: amount } },
    { returnDocument: 'after', session },
  );
  if (!customer) {
    throw new HttpError(409, field === 'rewardWalletBalance' ? 'The reward wallet balance is too low' : 'The wallet balance is too low');
  }

  const tx = new WalletTransaction({ customer: customerId, type, title, detail, amount, at: new Date() });
  await tx.save({ session });
  return customer;
}

export { moveMoney };
