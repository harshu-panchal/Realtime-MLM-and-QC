/** Admin endpoints to edit User and Driver Terms & Conditions and Support & Helpline independently. */
const express = require('express');
const { getSettings } = require('../../models/Settings');
const { formatAudience } = require('../content');
const { HttpError, text } = require('../../utils/http');

const router = express.Router();

function readString(val, label, max, required = false) {
  const s = text(val);
  if (required && !s) throw new HttpError(400, `Enter ${label}`);
  if (s.length > max) throw new HttpError(400, `${label} can be at most ${max} characters`);
  return s;
}

function readSections(list) {
  if (!Array.isArray(list)) throw new HttpError(400, 'Terms sections must be a list');
  if (list.length > 30) throw new HttpError(400, 'Up to 30 terms sections are allowed');
  return list.map((item, idx) => ({
    heading: readString(item?.heading, `Section ${idx + 1} heading`, 100, true),
    body: readString(item?.body, `Section ${idx + 1} content`, 2000, true),
  }));
}

function readFaqs(list) {
  if (!Array.isArray(list)) throw new HttpError(400, 'FAQs must be a list');
  if (list.length > 30) throw new HttpError(400, 'Up to 30 FAQs are allowed');
  return list.map((item, idx) => ({
    question: readString(item?.question, `FAQ ${idx + 1} question`, 200, true),
    answer: readString(item?.answer, `FAQ ${idx + 1} answer`, 1000, true),
  }));
}

async function respond(res) {
  const settings = await getSettings();
  res.json({
    user: formatAudience(settings.legalAndSupport?.user, 'user'),
    driver: formatAudience(settings.legalAndSupport?.driver, 'driver'),
  });
}

router.get('/', (_req, res) => respond(res));

router.put('/:audience', async (req, res) => {
  const { audience } = req.params;
  if (!['user', 'driver'].includes(audience)) {
    throw new HttpError(404, 'Unknown audience');
  }

  const body = req.body ?? {};
  const next = {
    termsTitle: readString(body.termsTitle, 'Terms title', 120, true),
    termsUpdatedAt: new Date(),
    termsSections: readSections(body.termsSections),
    privacyPolicy: readString(body.privacyPolicy, 'Privacy policy', 4000, true),
    supportTitle: readString(body.supportTitle, 'Support title', 120, true),
    helplinePhone: readString(body.helplinePhone, 'Helpline phone number', 30, true),
    whatsappNumber: readString(body.whatsappNumber, 'WhatsApp number', 30, false),
    supportEmail: readString(body.supportEmail, 'Support email', 120, true),
    supportHours: readString(body.supportHours, 'Support hours', 120, false),
    officeAddress: readString(body.officeAddress, 'Office address', 240, false),
    emergencyNote: readString(body.emergencyNote, 'Emergency note', 500, false),
    faqs: readFaqs(body.faqs ?? []),
  };

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.supportEmail)) {
    throw new HttpError(400, 'Enter a valid support email address');
  }

  const settings = await getSettings();
  if (!settings.legalAndSupport) settings.legalAndSupport = {};
  settings.legalAndSupport[audience] = next;
  await settings.save();

  await respond(res);
});

module.exports = router;
