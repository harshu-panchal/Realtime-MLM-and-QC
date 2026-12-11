import crypto from 'node:crypto';
import express from 'express';
import { VEHICLE_TYPES } from '../../models/Driver.js';
import { requireApproved } from '../../middleware/auth.js';
import { documentUpload } from '../../middleware/upload.js';
import * as verification from '../../services/verification.js';
import { DOCUMENT_TYPES, ID_TYPES } from '../../services/verification.js';
import { activeZones, placeIn } from '../../services/zones.js';
import { readPoint } from '../../services/location.js';
import { checkFile, saveFile, removeFile } from '../../utils/files.js';
import * as razorpay from '../../services/razorpay.js';

const ONLINE_SEED_LOCATION_MS = 15 * 60 * 1000;
import { sendUpload } from '../../utils/sendUpload.js';
import { HttpError, text } from '../../utils/http.js';


const router = express.Router();

const respond = (req, res) => res.json({ driver: req.driver.toClient() });

function requireType(type) {
  if (!Object.hasOwn(DOCUMENT_TYPES, type)) throw new HttpError(404, 'Unknown document');
  return type;
}

router.get('/', respond);

router.put('/personal', async (req, res) => {
  if (!verification.canEditPersonal(req.driver)) {
    throw new HttpError(409, 'Your details cannot be changed right now');
  }
  req.driver.personal = verification.parsePersonal(req.body, req.driver.phone);
  verification.record(req.driver, 'driver', 'Saved personal details');
  await req.driver.save();
  respond(req, res);
});

/** Lets drivers check the photos they sent. */
router.get('/documents/:type/:side', async (req, res) => {
  const document = req.driver.documents?.[requireType(req.params.type)];
  const file = req.params.side === 'back' ? document?.backFile : document?.file;
  if (!file) throw new HttpError(404, 'This file has not been uploaded');
  await sendUpload(res, file);
});

router.post('/documents/:type', documentUpload, async (req, res) => {
  const type = requireType(req.params.type);
  const { driver } = req;
  if (!verification.canEditDocument(driver, type)) {
    throw new HttpError(409, 'This document cannot be changed right now');
  }

  const previous = driver.documents?.[type];
  const details = verification.parseDetails(driver, type, req.body);
  const front = req.files?.front?.[0];
  const back = req.files?.back?.[0];

  // Old photos can be kept only while they still show the same document. A
  // rejection or a renewal always needs new ones.
  const renewal = driver.status === 'approved' && previous?.status === 'verified';
  const reusable =
    previous && !renewal && previous.status !== 'rejected' && previous.idType === details.idType;
  const needsBack = type === 'licence' || Boolean(ID_TYPES[details.idType]?.needsBack);
  const takesBack = needsBack || type === 'registration';

  if (!front && !(reusable && previous.file)) throw new HttpError(400, 'Add a photo of the front');
  if (needsBack && !back && !(reusable && previous.backFile)) {
    throw new HttpError(400, 'Add a photo of the back');
  }

  let vehicle;
  if (type === 'registration') {
    // An approved vehicle can only be changed through a new verification.
    const locked = driver.status === 'approved' && driver.vehicle.plate;
    const vehicleType = locked ? driver.vehicle.type : text(req.body?.vehicleType);
    if (!VEHICLE_TYPES.includes(vehicleType)) throw new HttpError(400, 'Choose a vehicle type');
    if (locked) details.number = driver.vehicle.plate;
    vehicle = { type: vehicleType, plate: details.number };
  }

  // A selfie has to be a photo; other documents may also be PDFs.
  const options = { allowPdf: type !== 'selfie' };
  const incoming = [front, takesBack ? back : null].filter(Boolean);
  incoming.forEach((file) => checkFile(file, options));

  const folder = `documents/${driver.id}`;
  const saved = [];
  const store = async (file) => {
    const path = await saveFile(file, folder, options);
    saved.push(path);
    return path;
  };

  const oldFiles = [previous?.file, previous?.backFile].filter(Boolean);
  let next;
  try {
    next = {
      file: front ? await store(front) : previous.file,
      backFile: !takesBack ? undefined : back ? await store(back) : reusable ? previous.backFile : undefined,
      originalName: front ? front.originalname.slice(0, 120) : previous.originalName,
      uploadedAt: new Date(),
      status: 'pending',
      verifiedUntil: previous?.verifiedUntil,
      ...details,
    };
    driver.set(`documents.${type}`, next);
    if (vehicle) driver.vehicle = vehicle;
    verification.record(driver, 'driver', `Uploaded: ${DOCUMENT_TYPES[type]}`);
    await driver.save();
  } catch (err) {
    await Promise.all(saved.map(removeFile));
    throw err;
  }

  const kept = new Set([next.file, next.backFile]);
  await Promise.all(oldFiles.filter((file) => !kept.has(file)).map(removeFile));
  respond(req, res);
});

router.post('/submit', async (req, res) => {
  if (req.body?.consent !== true) {
    throw new HttpError(400, 'Confirm that your details are true before submitting');
  }
  verification.submit(req.driver);
  await req.driver.save();
  respond(req, res);
});

router.patch('/online', requireApproved, async (req, res) => {
  if (typeof req.body?.online !== 'boolean') throw new HttpError(400, 'Invalid request');
  if (req.body.online && verification.licenceExpiry(req.driver).expired) {
    throw new HttpError(409, 'Your driving licence has expired. Upload the renewed licence.');
  }
  if (req.body.online && req.driver.onboardingPayment?.status === 'due') {
    throw new HttpError(
      409,
      `Pay the onboarding fee of ₹${req.driver.onboardingPayment.amount} to go online`,
    );
  }
  req.driver.online = req.body.online;
  // Offline drivers are not followed.
  if (!req.body.online) {
    req.driver.location = undefined;
  } else if (
    !req.driver.location &&
    req.driver.currentLocation?.lat !== undefined &&
    req.driver.currentLocation?.at &&
    Date.now() - req.driver.currentLocation.at.getTime() < ONLINE_SEED_LOCATION_MS
  ) {
    req.driver.location = {
      lat: req.driver.currentLocation.lat,
      lng: req.driver.currentLocation.lng,
      accuracy: req.driver.currentLocation.accuracy,
      at: req.driver.currentLocation.at,
    };
  }
  await req.driver.save();
  respond(req, res);
});

/** Starts the driver's online payment of their one-time onboarding fee. */
router.post('/onboarding-fee/pay/init', requireApproved, async (req, res) => {
  const amount = req.driver.onboardingPayment?.amount ?? 0;
  if (req.driver.onboardingPayment?.status !== 'due' || amount <= 0) {
    throw new HttpError(409, 'There is no onboarding fee due');
  }
  const live = razorpay.isConfigured();
  if (!live && process.env.NODE_ENV === 'production') {
    throw new HttpError(503, 'Online payment is not available. Contact support to settle another way.');
  }
  const receipt = `DRVONB_${req.driver.id}_${crypto.randomBytes(6).toString('hex')}`;
  const gatewayOrderId = live ? await razorpay.createGatewayOrder(amount, receipt) : receipt;
  const demoPaymentId = live ? null : `PG_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  res.json({
    amount,
    gatewayOrderId,
    keyId: live ? razorpay.keyId() : null,
    ...(demoPaymentId && { demoPaymentId }),
  });
});

/** Verifies the payment and clears the onboarding fee, letting the driver go online. */
router.post('/onboarding-fee/pay/verify', requireApproved, async (req, res) => {
  const live = razorpay.isConfigured();
  const { gatewayOrderId, gatewayPaymentId, signature } = req.body ?? {};
  if (!text(gatewayOrderId) || !text(gatewayPaymentId)) throw new HttpError(400, 'Payment reference is required');
  if (live && !razorpay.isSigned(gatewayOrderId, gatewayPaymentId, signature)) {
    throw new HttpError(400, 'The payment could not be verified');
  }
  if (req.driver.onboardingPayment?.status !== 'due') throw new HttpError(409, 'There is no onboarding fee due');
  req.driver.set('onboardingPayment.status', 'paid');
  req.driver.set('onboardingPayment.paidAt', new Date());
  req.driver.set('onboardingPayment.reference', gatewayPaymentId);
  await req.driver.save();
  respond(req, res);
});

/** Saves the driver's auto-fetched current location on their account (even while offline or pending). */
router.post('/current-location', async (req, res) => {
  const point = readPoint(req.body?.location ?? req.body);
  const address = text(req.body?.address).slice(0, 200);
  const area = text(req.body?.area).slice(0, 60);
  const city = text(req.body?.city).slice(0, 60);
  const pincode = text(req.body?.pincode).slice(0, 10);

  const zones = await activeZones();
  const { zone } = placeIn(zones, point);
  const now = new Date();

  req.driver.currentLocation = {
    ...point,
    address,
    area,
    city,
    pincode,
    zone: zone?.name ?? '',
    at: now,
  };
  if (req.driver.status === 'approved' && req.driver.online) {
    req.driver.location = { ...point, at: now };
  }
  await req.driver.save();

  res.json({
    driver: req.driver.toClient(),
    inUse: zones.length > 0,
    zone: zone?.name ?? null,
  });
});

/** The live position, sent every few seconds while online. */
router.post('/location', requireApproved, async (req, res) => {
  if (!req.driver.online) throw new HttpError(409, 'Go online to share your location');
  const location = { ...readPoint(req.body), at: new Date() };
  // Only while still online, in case the driver has just switched off.
  await req.driver.constructor.updateOne({ _id: req.driver._id, online: true }, { location });
  const zones = await activeZones();
  res.json({ inUse: zones.length > 0, zone: placeIn(zones, location).zone?.name ?? null });
});

export default router;
