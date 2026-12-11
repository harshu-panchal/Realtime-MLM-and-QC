/**
 * Non-destructive CLI migration for legacy Shop.categories embedded services:
 *   node src/scripts/migrateLegacyServices.js --dry-run
 *   node src/scripts/migrateLegacyServices.js
 */

import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { migrateLegacyShopServices } from '../services/migration.js';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  await connectDB();
  try {
    const result = await migrateLegacyShopServices({ dryRun });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
