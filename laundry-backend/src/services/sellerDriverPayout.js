/**
 * What a shop owes its own (personal) driver, leg by leg (see
 * models/SellerDriverPayout, logged in services/orders.recordSellerDriverPayout).
 * An 'online' row settles itself when services/shopEarnings.payShop withholds
 * it from the shop's payout. A 'cod' row is different: the driver already
 * holds the full cash from the customer, keeps this amount as their own fee,
 * and hands the rest to the shop directly, outside the app — there is no
 * admin in the middle to verify it, so the shop itself confirms receipt here.
 */
const { SellerDriverPayout } = require('../models/SellerDriverPayout');
const { round2 } = require('./billing');
const { HttpError } = require('../utils/http');

/** Pending COD-leg amounts this shop owes, grouped by driver. */
async function owedByShop(shop) {
  const rows = await SellerDriverPayout.aggregate([
    { $match: { shop: shop._id, source: 'cod', status: 'pending' } },
    { $group: { _id: '$driver', amount: { $sum: '$amount' }, legs: { $sum: 1 } } },
  ]);
  return rows.map((row) => ({ driver: row._id, amount: round2(row.amount), legs: row.legs }));
}

/**
 * The shop confirms this driver handed over the COD cash left after keeping
 * their own fee. Marks every currently-pending COD row for that pair settled
 * — re-read here rather than trusting a stale total, since more COD legs may
 * have completed since the shop last checked.
 */
async function confirmCollection(shop, driverId) {
  const pending = await SellerDriverPayout.find({ shop: shop._id, driver: driverId, source: 'cod', status: 'pending' });
  if (!pending.length) throw new HttpError(409, 'Nothing is pending for this driver');

  await SellerDriverPayout.updateMany(
    { _id: { $in: pending.map((row) => row._id) } },
    { status: 'settled', settledAt: new Date() },
  );
  return { amount: round2(pending.reduce((sum, row) => sum + row.amount, 0)), legs: pending.length };
}

module.exports = { owedByShop, confirmCollection };
