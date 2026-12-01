/**
 * Approves a driver without the admin panel. The driver must have submitted for
 * verification. Check the printed files before relying on this.
 *
 *   npm run driver:approve -- 9988776656
 */
require('dotenv').config({ quiet: true });

const path = require('node:path');
const mongoose = require('mongoose');
const { connectDB } = require('../config/db');
const { Driver, DOCUMENT_TYPES } = require('../models/Driver');
const verification = require('../services/verification');
const { UPLOAD_ROOT } = require('../utils/files');
const { parsePhone } = require('../utils/http');

async function approve() {
  const phone = parsePhone(process.argv[2]);
  await connectDB();

  const driver = await Driver.findOne({ phone });
  if (!driver) throw new Error(`No driver is registered with ${phone}`);
  if (driver.status !== 'pending' || verification.stateOf(driver) !== 'submitted') {
    throw new Error('This driver has not submitted for verification');
  }

  for (const type of Object.keys(DOCUMENT_TYPES)) {
    const document = driver.documents[type];
    for (const file of [document.file, document.backFile].filter(Boolean)) {
      console.log(`${DOCUMENT_TYPES[type]}: ${path.join(UPLOAD_ROOT, file)}`);
    }
    verification.reviewDocument(
      driver,
      type,
      { decision: 'verified', uploadedAt: document.uploadedAt.toISOString() },
      'script',
    );
  }
  verification.approve(driver, 'script');
  await driver.save();
  console.log(`${driver.name} is approved.`);
}

approve()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
