/**
 * The rules of driver identity verification. Nothing here reads or writes the
 * database: functions take a driver document and change it, and the caller saves.
 *
 *   draft -> submitted -> approved
 *                      -> changes_requested -> submitted
 *                      -> rejected
 *
 * An approved driver stays approved while a renewed document is reviewed.
 */
const { dayKey, addDays } = require('../utils/time');
const { HttpError, text, parsePhone } = require('../utils/http');

// In the order the driver is asked for them.
const DOCUMENT_TYPES = {
  selfie: 'Selfie photo',
  identity: 'Identity proof',
  licence: 'Driving licence',
  registration: 'Vehicle registration (RC)',
};
const TYPES = Object.keys(DOCUMENT_TYPES);

const ID_TYPES = {
  aadhaar: { label: 'Aadhaar card', needsBack: true, pattern: /^\d{12}$/, hint: '12 digits' },
  pan: { label: 'PAN card', needsBack: false, pattern: /^[A-Z]{5}\d{4}[A-Z]$/, hint: 'like ABCDE1234F' },
  voter: { label: 'Voter ID', needsBack: true, pattern: /^[A-Z]{3}\d{7}$/, hint: 'like ABC1234567' },
  passport: { label: 'Passport', needsBack: true, pattern: /^[A-Z]\d{7}$/, hint: 'like A1234567' },
};

const STATES = ['draft', 'submitted', 'changes_requested', 'approved', 'rejected'];
const LICENCE_PATTERN = /^[A-Z]{2}[0-9A-Z]{8,16}$/;
const PLATE_PATTERN = /^[A-Z]{2} ?\d{1,2} ?[A-Z]{0,3} ?\d{4}$/;
const EXPIRY_WARNING_DAYS = 30;
const MIN_AGE = 18;
const MAX_AGE = 75;
const HISTORY_LIMIT = 100;

const normaliseNumber = (value) => text(value).toUpperCase().replace(/[\s-]/g, '');

/** Drivers saved before verification states existed get one from their account. */
const stateOf = (driver) =>
  driver.verification?.state ?? (driver.status === 'pending' ? 'draft' : 'approved');

function record(driver, by, action, note = '') {
  if (!driver.verification?.state) driver.set('verification.state', stateOf(driver));
  driver.verification.history.push({ at: new Date(), by, action, note });
  const { history } = driver.verification;
  if (history.length > HISTORY_LIMIT) {
    driver.verification.history = history.slice(-HISTORY_LIMIT);
  }
}

function setState(driver, state, changes = {}) {
  driver.set('verification.state', state);
  for (const [key, value] of Object.entries(changes)) driver.set(`verification.${key}`, value);
}

/* ---------- Reading ---------- */

const personalComplete = (driver) => {
  const p = driver.personal;
  return Boolean(p?.dob && p.address && p.city && p.pincode && p.emergencyPhone);
};

/** When the last licence an admin verified runs out. */
function licenceExpiry(driver, today = dayKey()) {
  const expiresOn = driver.documents?.licence?.verifiedUntil ?? null;
  return {
    expiresOn,
    expired: Boolean(expiresOn) && expiresOn < today,
    expiring: Boolean(expiresOn) && expiresOn >= today && expiresOn <= addDays(today, EXPIRY_WARNING_DAYS),
  };
}

/** Whether a document has every photo and detail a review needs. */
function hasAllDetails(driver, type) {
  const document = driver.documents?.[type];
  if (!document?.file) return false;
  if (type === 'selfie') return true;
  if (!document.number) return false;
  if (type === 'identity') {
    const rule = ID_TYPES[document.idType];
    return Boolean(rule) && (!rule.needsBack || Boolean(document.backFile));
  }
  if (type === 'licence') {
    return Boolean(document.backFile) && document.expiresOn >= dayKey();
  }
  return Boolean(driver.vehicle?.plate);
}

/** Complete, and not waiting to be replaced. */
const documentComplete = (driver, type) =>
  driver.documents?.[type]?.status !== 'rejected' && hasAllDetails(driver, type);

function canEditDocument(driver, type) {
  if (driver.status === 'blocked') return false;
  const state = stateOf(driver);
  const document = driver.documents?.[type];

  if (driver.status === 'pending') {
    if (state !== 'draft' && state !== 'changes_requested') return false;
    // A verified document is locked, unless details are still missing from it.
    return document?.status !== 'verified' || !documentComplete(driver, type);
  }
  // Approved: only to fill a gap, replace a rejected file or renew a licence.
  if (!document || document.status === 'rejected') return true;
  if (type !== 'licence' || document.status !== 'verified') return false;
  const { expired, expiring } = licenceExpiry(driver);
  return expired || expiring;
}

function canEditPersonal(driver) {
  if (driver.status === 'blocked') return false;
  if (driver.status === 'approved') return !personalComplete(driver);
  return ['draft', 'changes_requested'].includes(stateOf(driver));
}

const needsReview = (driver) =>
  driver.status === 'pending'
    ? stateOf(driver) === 'submitted'
    : driver.status === 'approved' &&
      TYPES.some((type) => driver.documents?.[type]?.status === 'pending');

/** The same test as `needsReview`, as a database filter. */
const REVIEW_QUEUE = {
  $or: [
    { status: 'pending', 'verification.state': 'submitted' },
    { status: 'approved', $or: TYPES.map((type) => ({ [`documents.${type}.status`]: 'pending' })) },
  ],
};

/** Verification details for the driver's own app and for the admin. */
function view(driver) {
  const personal = driver.personal ?? {};
  return {
    verification: {
      state: stateOf(driver),
      note: driver.verification?.note ?? '',
      submittedAt: driver.verification?.submittedAt ?? null,
    },
    personal: {
      dob: personal.dob ?? '',
      address: personal.address ?? '',
      city: personal.city ?? '',
      pincode: personal.pincode ?? '',
      emergencyPhone: personal.emergencyPhone ?? '',
      complete: personalComplete(driver),
      editable: canEditPersonal(driver),
    },
    licence: licenceExpiry(driver),
    documents: TYPES.map((type) => {
      const document = driver.documents?.[type];
      return {
        type,
        label: DOCUMENT_TYPES[type],
        status: document?.status ?? 'missing',
        uploadedAt: document?.uploadedAt ?? null,
        reason: document?.status === 'rejected' ? (document.reason ?? '') : '',
        idType: document?.idType ?? '',
        number: document?.number ?? '',
        expiresOn: document?.expiresOn ?? '',
        hasFront: Boolean(document?.file),
        hasBack: Boolean(document?.backFile),
        complete: documentComplete(driver, type),
        editable: canEditDocument(driver, type),
      };
    }),
  };
}

/* ---------- Driver input ---------- */

function parseDay(value, label) {
  const day = text(value);
  const date = new Date(`${day}T00:00:00Z`);
  const real =
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().startsWith(day);
  if (!real) throw new HttpError(400, `Enter a valid ${label}`);
  return day;
}

function parsePersonal(body, ownPhone) {
  const dob = parseDay(body?.dob, 'date of birth');
  const today = dayKey();
  const yearsAgo = (years) => `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
  if (dob > yearsAgo(MIN_AGE)) throw new HttpError(400, `Drivers must be at least ${MIN_AGE} years old`);
  if (dob < yearsAgo(MAX_AGE)) throw new HttpError(400, 'Check your date of birth');

  const address = text(body?.address);
  if (address.length < 10 || address.length > 200) {
    throw new HttpError(400, 'Enter your full home address (10 to 200 characters)');
  }
  const city = text(body?.city);
  if (city.length < 2 || city.length > 60) throw new HttpError(400, 'Enter your city');
  const pincode = text(body?.pincode);
  if (!/^[1-9]\d{5}$/.test(pincode)) throw new HttpError(400, 'Enter a valid 6-digit PIN code');
  const emergencyPhone = parsePhone(body?.emergencyPhone);
  if (emergencyPhone === ownPhone) {
    throw new HttpError(400, 'The emergency number must be different from your own');
  }
  return { dob, address, city, pincode, emergencyPhone };
}

/** Checks the typed details that go with a document. */
function parseDetails(driver, type, body) {
  if (type === 'selfie') return {};

  if (type === 'identity') {
    const idType = text(body?.idType);
    if (!Object.hasOwn(ID_TYPES, idType)) throw new HttpError(400, 'Choose the type of ID');
    const rule = ID_TYPES[idType];
    const number = normaliseNumber(body?.number);
    if (!rule.pattern.test(number)) {
      throw new HttpError(400, `Enter a valid ${rule.label} number (${rule.hint})`);
    }
    // Only the last four Aadhaar digits are kept; the full number must not be stored.
    return { idType, number: idType === 'aadhaar' ? `XXXX XXXX ${number.slice(-4)}` : number };
  }

  if (type === 'licence') {
    const number = normaliseNumber(body?.number);
    if (!LICENCE_PATTERN.test(number)) {
      throw new HttpError(400, 'Enter the licence number as printed, like MP09 20190012345');
    }
    const expiresOn = parseDay(body?.expiresOn, 'expiry date');
    if (expiresOn < dayKey()) throw new HttpError(400, 'This licence has expired');
    return { number, expiresOn };
  }

  const plate = text(body?.plate).toUpperCase().replace(/\s+/g, ' ');
  if (!PLATE_PATTERN.test(plate)) {
    throw new HttpError(400, 'Enter a valid number plate, like MP09 AB 4521');
  }
  return { number: plate };
}

function submit(driver) {
  const state = stateOf(driver);
  if (driver.status !== 'pending' || !['draft', 'changes_requested'].includes(state)) {
    throw new HttpError(409, 'There is nothing to submit right now');
  }
  const missing = [
    !personalComplete(driver) && 'Personal details',
    ...TYPES.filter((type) => !documentComplete(driver, type)).map((type) => DOCUMENT_TYPES[type]),
  ].filter(Boolean);
  if (missing.length) throw new HttpError(400, `Still needed: ${missing.join(', ')}`);

  setState(driver, 'submitted', { submittedAt: new Date(), note: '' });
  record(driver, 'driver', 'Submitted for verification');
}

/* ---------- Admin decisions ---------- */

function parseReason(value) {
  const reason = text(value);
  if (reason.length < 3 || reason.length > 200) {
    throw new HttpError(400, 'Enter a reason (3 to 200 characters)');
  }
  return reason;
}

function reviewDocument(driver, type, { decision, reason, uploadedAt }, by) {
  const document = Object.hasOwn(DOCUMENT_TYPES, type) && driver.documents?.[type];
  if (!document) throw new HttpError(404, 'This document has not been uploaded');
  if (!['verified', 'rejected'].includes(decision)) throw new HttpError(400, 'Invalid request');

  const open =
    driver.status === 'pending'
      ? stateOf(driver) === 'submitted'
      : driver.status === 'approved' && document.status === 'pending';
  if (!open) throw new HttpError(409, 'This document is not waiting for review');
  // Guards against approving a file the admin has not seen.
  if (uploadedAt !== document.uploadedAt.toISOString()) {
    throw new HttpError(409, 'The driver has uploaded a newer file. Review it again.');
  }

  const note = decision === 'rejected' ? parseReason(reason) : '';
  if (decision === 'verified') {
    if (!hasAllDetails(driver, type)) {
      throw new HttpError(409, 'Details are missing or the document has expired. Reject it instead.');
    }
    if (type === 'licence') {
      if (document.expiresOn < dayKey()) throw new HttpError(409, 'This licence has expired');
      document.verifiedUntil = document.expiresOn;
    }
  } else if (type === 'licence' && document.verifiedUntil === document.expiresOn) {
    // Taking back an approval of this same licence.
    document.verifiedUntil = undefined;
  }

  document.status = decision;
  document.reason = note;
  document.reviewedAt = new Date();
  document.reviewedBy = by;
  record(driver, by, `${decision === 'verified' ? 'Verified' : 'Rejected'}: ${DOCUMENT_TYPES[type]}`, note);
}

function decide(driver, state, by, note = '') {
  setState(driver, state, { decidedAt: new Date(), decidedBy: by, note });
}

function requireSubmitted(driver) {
  if (driver.status !== 'pending' || stateOf(driver) !== 'submitted') {
    throw new HttpError(409, 'This application is not waiting for a decision');
  }
}

function approve(driver, by) {
  requireSubmitted(driver);
  const unverified = TYPES.filter((type) => driver.documents?.[type]?.status !== 'verified');
  if (unverified.length) {
    throw new HttpError(409, `Verify every document first: ${unverified.map((t) => DOCUMENT_TYPES[t]).join(', ')}`);
  }
  if (!personalComplete(driver)) throw new HttpError(409, 'Personal details are missing');
  if (!driver.vehicle.plate) throw new HttpError(409, 'The number plate is missing');
  if (licenceExpiry(driver).expired) throw new HttpError(409, 'The driving licence has expired');

  driver.status = 'approved';
  decide(driver, 'approved', by);
  record(driver, by, 'Approved the driver');
}

function requestChanges(driver, note, by) {
  requireSubmitted(driver);
  const rejected = TYPES.some((type) => driver.documents?.[type]?.status === 'rejected');
  // With no rejected document, the driver needs to be told what to fix.
  const message = rejected && !text(note) ? '' : parseReason(note);
  decide(driver, 'changes_requested', by, message);
  record(driver, by, 'Asked for changes', message);
}

function rejectApplication(driver, reason, by) {
  if (driver.status !== 'pending' || !['submitted', 'changes_requested'].includes(stateOf(driver))) {
    throw new HttpError(409, 'This application cannot be rejected now');
  }
  const note = parseReason(reason);
  decide(driver, 'rejected', by, note);
  record(driver, by, 'Rejected the application', note);
}

/**
 * Sends an approved or rejected driver back to verification. The listed
 * documents have to be uploaded again.
 */
function reverify(driver, { reason, documents }, by) {
  const approved = driver.status === 'approved';
  if (!approved && !(driver.status === 'pending' && stateOf(driver) === 'rejected')) {
    throw new HttpError(409, 'Only approved or rejected drivers can be sent back');
  }
  const note = parseReason(reason);
  const types = Array.isArray(documents) ? documents : [];
  if (types.some((type) => !Object.hasOwn(DOCUMENT_TYPES, type))) {
    throw new HttpError(400, 'Unknown document');
  }
  if (approved && !types.length) throw new HttpError(400, 'Choose at least one document to redo');

  for (const type of types) {
    const document = driver.documents?.[type];
    if (!document) continue;
    document.status = 'rejected';
    document.reason = note;
    if (type === 'licence') document.verifiedUntil = undefined;
  }
  driver.status = 'pending';
  driver.online = false;
  decide(driver, 'changes_requested', by, note);
  record(driver, by, 'Required verification again', note);
}

module.exports = {
  DOCUMENT_TYPES,
  ID_TYPES,
  STATES,
  stateOf,
  record,
  view,
  licenceExpiry,
  documentComplete,
  canEditDocument,
  canEditPersonal,
  needsReview,
  REVIEW_QUEUE,
  parsePersonal,
  parseDetails,
  submit,
  reviewDocument,
  approve,
  requestChanges,
  rejectApplication,
  reverify,
};
