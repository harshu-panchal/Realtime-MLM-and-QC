/**
 * One-time migration: Laundry no longer has its own wallet (see
 * app/laundry/services/wallet.js) — it shares the exact same wallet as
 * Quick Commerce and E-commerce. This moves whatever is still sitting in
 * `LaundryCustomer.walletBalance` into the matching main app User's shared
 * wallet, then zeroes the laundry-only field so it can never be double
 * counted or read by mistake.
 *
 * Matching is by phone: each laundry customer is tied to the main User whose
 * `verifiedPhone` equals the laundry customer's phone (same rule the laundry
 * gateway itself uses to bridge the two systems). A laundry customer with no
 * matching main User is reported but left untouched — it needs a human to
 * look at it, not an automatic guess.
 *
 * SAFE TO RUN MORE THAN ONCE: once a laundry customer's balance is moved, it
 * is set to 0, so a second run finds nothing left to migrate for them.
 *
 * USAGE:
 *   node backend/scripts/migrate-laundry-wallet-to-main-wallet.js
 *
 * Optional env:
 *   MIGRATE_DRY_RUN=true   Report what would move, without moving anything.
 */

import dotenv from 'dotenv';
import mongoose from 'mongoose';
import connectDB from '../app/dbConfig/dbConfig.js';
import MainUser from '../app/models/customer.js';
import { creditWallet } from '../app/services/finance/walletService.js';
import { OWNER_TYPE } from '../app/constants/finance.js';
import { normalizePhoneNumber } from '../app/utils/phone.js';
import { Customer as LaundryCustomer } from '../app/laundry/models/Customer.js';
import { WalletTransaction as LaundryWalletTransaction } from '../app/laundry/models/Finance.js';

dotenv.config();

async function main() {
  await connectDB();
  const dryRun = String(process.env.MIGRATE_DRY_RUN || 'false').toLowerCase() === 'true';
  if (dryRun) console.log('DRY RUN — nothing will be written.\n');

  const stats = { processed: 0, migrated: 0, unmatched: 0, totalMoved: 0, unmatchedRows: [] };

  const cursor = LaundryCustomer.find({ walletBalance: { $gt: 0 } }).cursor();
  for await (const laundryCustomer of cursor) {
    stats.processed += 1;
    const amount = Number(laundryCustomer.walletBalance || 0);
    const phone = normalizePhoneNumber(laundryCustomer.phone);
    const mainUser = await MainUser.findOne({ verifiedPhone: phone }).select('_id name');

    if (!mainUser) {
      stats.unmatched += 1;
      stats.unmatchedRows.push({
        laundryCustomerId: String(laundryCustomer._id),
        name: laundryCustomer.name,
        phone: laundryCustomer.phone,
        amount,
      });
      continue;
    }

    if (!dryRun) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          await creditWallet({
            ownerType: OWNER_TYPE.CUSTOMER,
            ownerId: mainUser._id,
            amount,
            session,
            ledgerDescription: 'Laundry wallet balance migrated to the shared wallet',
          });
          await new LaundryWalletTransaction({
            customer: laundryCustomer._id,
            type: 'spent',
            title: 'Moved to the shared wallet',
            detail: 'One-time migration: Laundry now shares the Quick/Ecom wallet',
            amount: -amount,
            at: new Date(),
          }).save({ session });
          await LaundryCustomer.updateOne(
            { _id: laundryCustomer._id },
            { $set: { walletBalance: 0 } },
            { session },
          );
        });
      } finally {
        await session.endSession();
      }
    }

    stats.migrated += 1;
    stats.totalMoved += amount;
    console.log(
      `${dryRun ? '[dry run] would move' : 'moved'} ₹${amount} — laundry customer ${laundryCustomer.name} (${laundryCustomer.phone}) -> main user ${mainUser.name} (${mainUser._id})`,
    );
  }

  console.log('\n=== Migration Summary ===');
  console.log(`Processed        : ${stats.processed}`);
  console.log(`Migrated         : ${stats.migrated}`);
  console.log(`Total moved      : ₹${stats.totalMoved}`);
  console.log(`Unmatched        : ${stats.unmatched}`);

  if (stats.unmatchedRows.length) {
    console.log('\nThese laundry customers have no matching main app account by phone — left untouched:');
    stats.unmatchedRows.forEach((row) => {
      console.log(`  ${row.laundryCustomerId}  ${row.name}  ${row.phone}  ₹${row.amount}`);
    });
    console.log('\nThese need manual review — DO NOT auto-reconcile.');
  }

  await mongoose.disconnect();
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
