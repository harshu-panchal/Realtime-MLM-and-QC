/** Public endpoints serving Admin-managed Terms & Conditions and Support/Helpline separately for User and Driver apps. */
const express = require('express');
const { getSettings } = require('../models/Settings');
const { HttpError } = require('../utils/http');

const router = express.Router();

function formatAudience(doc, audience) {
  const raw = doc?.toObject?.() ?? doc ?? {};
  return {
    audience,
    termsTitle: raw.termsTitle || '',
    termsUpdatedAt: raw.termsUpdatedAt ?? null,
    termsSections: Array.isArray(raw.termsSections) ? raw.termsSections : [],
    privacyPolicy: raw.privacyPolicy || '',
    supportTitle: raw.supportTitle || '',
    helplinePhone: raw.helplinePhone || '',
    whatsappNumber: raw.whatsappNumber || '',
    supportEmail: raw.supportEmail || '',
    supportHours: raw.supportHours || '',
    officeAddress: raw.officeAddress || '',
    emergencyNote: raw.emergencyNote || '',
    faqs: Array.isArray(raw.faqs) ? raw.faqs : [],
  };
}

router.get('/:audience', async (req, res) => {
  const { audience } = req.params;
  if (!['user', 'driver'].includes(audience)) {
    throw new HttpError(404, 'Unknown audience');
  }
  const settings = await getSettings();
  res.json(formatAudience(settings.legalAndSupport?.[audience], audience));
});

module.exports = { router, formatAudience };
