/**
 * One-off, non-destructive migration: copies the old flat
 * billing.driver.pickupPerKm / deliveryPerKm into the new tiered
 * billing.driverPayout.{pickup,delivery} shape (baseFee: 0, includedKm: 0,
 * perKmAfter: <old value>), so independent-driver pay is unchanged until an
 * admin reconfigures it. Safe to run more than once; does nothing once the
 * new fields already hold a non-zero rate.
 *
 *   node src/scripts/migrateDriverPayoutConfig.js --dry-run
 *   node src/scripts/migrateDriverPayoutConfig.js
 */
require('dotenv').config({ path: ['.env.local', '.env'] });

const mongoose = require('mongoose');
const { connectDB } = require('../config/db');
const { getSettings } = require('../models/Settings');

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  await connectDB();
  try {
    const settings = await getSettings();
    const { driver, driverPayout } = settings.billing;
    const changes = {};

    for (const [leg, oldKey] of [['pickup', 'pickupPerKm'], ['delivery', 'deliveryPerKm']]) {
      const already = driverPayout?.[leg]?.perKmAfter || driverPayout?.[leg]?.baseFee;
      if (already) continue;
      const oldRate = driver?.[oldKey] ?? 0;
      if (!oldRate) continue;
      changes[leg] = { baseFee: 0, includedKm: 0, perKmAfter: oldRate };
    }

    if (!Object.keys(changes).length) {
      console.log('Nothing to migrate: driverPayout is already set, or there was no old rate.');
      return;
    }
    console.log('Will set billing.driverPayout:', JSON.stringify(changes, null, 2));
    if (dryRun) {
      console.log('(dry run: nothing written)');
      return;
    }
    for (const [leg, value] of Object.entries(changes)) settings.billing.driverPayout[leg] = value;
    await settings.save();
    console.log('Migrated.');
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
