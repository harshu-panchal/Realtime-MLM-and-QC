const crypto = require('node:crypto');
const { Customer } = require('../models/Customer');

/** "ANITA482" */
async function newReferralCode(name) {
  const stem = name.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6) || 'FRESH';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = `${stem}${crypto.randomInt(100, 1000)}`;
    if (!(await Customer.exists({ referralCode: code }))) return code;
  }
  return `${stem}${crypto.randomInt(100000, 1000000)}`;
}

module.exports = { newReferralCode };
