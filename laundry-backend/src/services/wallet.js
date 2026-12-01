const { Customer } = require('../models/Customer');
const { WalletTransaction } = require('../models/Finance');
const { HttpError } = require('../utils/http');

/** Adds (or, with a negative amount, removes) money. A balance never goes below zero. */
async function moveMoney(customerId, { type, title, detail = '', amount }, { session } = {}) {
  const filter = { _id: customerId };
  if (amount < 0) filter.walletBalance = { $gte: -amount };

  const customer = await Customer.findOneAndUpdate(
    filter,
    { $inc: { walletBalance: amount } },
    { returnDocument: 'after', session },
  );
  if (!customer) throw new HttpError(409, 'The wallet balance is too low');

  const tx = new WalletTransaction({ customer: customerId, type, title, detail, amount, at: new Date() });
  await tx.save({ session });
  return customer;
}

module.exports = { moveMoney };
