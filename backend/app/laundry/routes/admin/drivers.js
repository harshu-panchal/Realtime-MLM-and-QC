import express from 'express';
import { Driver, DOCUMENT_TYPES, VEHICLE_TYPES } from '../../models/Driver.js';
import { Job } from '../../models/Job.js';
import { Session } from '../../models/Session.js';
import { getSettings } from '../../models/Settings.js';
import { OPEN_JOB, syncFromJob } from '../../services/orders.js';
import { driverStats, activity } from '../../services/driverStats.js';
import * as verification from '../../services/verification.js';
import { sendUpload } from '../../utils/sendUpload.js';
import { requireId } from '../../utils/query.js';
import { HttpError, text, parsePhone } from '../../utils/http.js';
import {
  adminList as adminListOnboardingDeposits,
  getReceiptForAdmin as getOnboardingDepositReceipt,
  approveDeposit as approveOnboardingDeposit,
  rejectDeposit as rejectOnboardingDeposit,
} from '../../services/driverOnboardingDeposit.js';

const TYPES = Object.keys(DOCUMENT_TYPES);

const router = express.Router();

const brief = (driver) => ({
  id: driver.id,
  name: driver.name,
  phone: driver.phone,
  vehicle: { type: driver.vehicle.type, plate: driver.vehicle.plate },
});

const labelsWith = (driver, status) =>
  TYPES.filter((type) => driver.documents?.[type]?.status === status).map((t) => DOCUMENT_TYPES[t]);

router.get('/', async (_req, res) => {
  const [drivers, statsFor] = await Promise.all([Driver.find().sort({ createdAt: 1 }), driverStats()]);

  const pending = drivers.filter((d) => d.status === 'pending');

  // Longest waiting first.
  const waiting = pending
    .filter(verification.needsReview)
    .sort((a, b) => a.verification.submittedAt - b.verification.submittedAt)
    .map((driver) => ({
      ...brief(driver),
      submittedAt: driver.verification.submittedAt,
      verified: labelsWith(driver, 'verified').length,
      total: TYPES.length,
    }));

  const renewals = drivers
    .filter((d) => d.status === 'approved' && verification.needsReview(d))
    .map((driver) => ({ ...brief(driver), documents: labelsWith(driver, 'pending') }));

  const incomplete = pending
    .filter((d) => !verification.needsReview(d))
    .map((driver) => ({ ...brief(driver), state: verification.stateOf(driver) }));

  const active = drivers
    .filter((d) => d.status !== 'pending')
    .map((driver) => {
      const stats = statsFor(driver._id);
      return {
        id: driver.id,
        name: driver.name,
        phone: driver.phone,
        active: driver.status === 'approved',
        activity: activity(driver, stats),
        licence: verification.licenceExpiry(driver),
        jobsToday: stats.jobsToday,
        completedMonth: stats.completedMonth,
        onTimePercent: stats.onTimePercent,
        cashHeld: stats.cashHeld,
      };
    })
    .sort((a, b) => b.completedMonth - a.completedMonth || a.name.localeCompare(b.name));

  res.json({ waiting, renewals, incomplete, drivers: active });
});

router.post('/', async (req, res) => {
  const name = text(req.body?.name);
  if (name.length < 2 || name.length > 60) throw new HttpError(400, "Enter the driver's full name");
  const phone = parsePhone(req.body?.phone);
  const type = text(req.body?.type);
  if (!VEHICLE_TYPES.includes(type)) throw new HttpError(400, 'Choose a vehicle type');
  const plate = text(req.body?.plate).toUpperCase().replace(/\s+/g, ' ');
  if (!/^[A-Z]{2} ?\d{1,2} ?[A-Z]{0,3} ?\d{4}$/.test(plate)) {
    throw new HttpError(400, 'Enter a valid number plate, like MP09 AB 4521');
  }

  try {
    await Driver.create({ name, phone, vehicle: { type, plate } });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'A driver already uses this mobile number');
    throw err;
  }
  res.status(201).json({ ok: true });
});

async function findDriver(id) {
  const driver = await Driver.findById(requireId(id, 'Driver'));
  if (!driver) throw new HttpError(404, 'Driver not found');
  return driver;
}

/** Other accounts using the same licence, ID or number plate. */
async function duplicatesOf(driver) {
  const { licence, identity } = driver.documents ?? {};
  const checks = [
    ['Driving licence number', 'documents.licence.number', licence?.number],
    // Masked Aadhaar numbers repeat by chance, so they are not compared.
    ['ID number', 'documents.identity.number', identity?.idType !== 'aadhaar' && identity?.number],
    ['Number plate', 'vehicle.plate', driver.vehicle.plate],
  ].filter(([, , value]) => value);

  const found = await Promise.all(
    checks.map(async ([field, path, value]) => {
      const others = await Driver.find({ _id: { $ne: driver._id }, [path]: value }).limit(5);
      return others.map((other) => ({ field, id: other.id, name: other.name, phone: other.phone }));
    }),
  );
  return found.flat();
}

async function detail(driver) {
  const view = verification.view(driver);
  const state = view.verification.state;
  const submitted = driver.status === 'pending' && state === 'submitted';

  return {
    driver: {
      ...brief(driver),
      status: driver.status,
      appliedAt: driver.createdAt,
      personal: view.personal,
      licence: view.licence,
      verification: {
        ...view.verification,
        decidedAt: driver.verification?.decidedAt ?? null,
        decidedBy: driver.verification?.decidedBy ?? '',
        history: [...(driver.verification?.history ?? [])]
          .reverse()
          .map(({ at, by, action, note }) => ({ at, by, action, note })),
      },
      documents: view.documents.map((document) => {
        const stored = driver.documents?.[document.type];
        return {
          ...document,
          idLabel: verification.ID_TYPES[document.idType]?.label ?? '',
          reason: stored?.reason ?? '',
          reviewedAt: stored?.reviewedAt ?? null,
          reviewedBy: stored?.reviewedBy ?? '',
          reviewable:
            Boolean(stored) &&
            (submitted || (driver.status === 'approved' && stored.status === 'pending')),
        };
      }),
    },
    duplicates: await duplicatesOf(driver),
  };
}

const respond = async (res, driver) => res.json(await detail(driver));

/** Drivers' "Add Money" bank-transfer payments of their onboarding fee. */
router.get('/onboarding-deposits', async (req, res) => {
  res.json(await adminListOnboardingDeposits({ status: req.query.status }));
});

router.get('/onboarding-deposits/:id/receipt', async (req, res) => {
  const receipt = await getOnboardingDepositReceipt(requireId(req.params.id, 'Deposit'));
  await sendUpload(res, receipt);
});

router.post('/onboarding-deposits/:id/approve', async (req, res) => {
  await approveOnboardingDeposit(requireId(req.params.id, 'Deposit'), { adminEmail: req.admin.email });
  res.json({ ok: true });
});

router.post('/onboarding-deposits/:id/reject', async (req, res) => {
  await rejectOnboardingDeposit(requireId(req.params.id, 'Deposit'), { adminEmail: req.admin.email, note: req.body?.note });
  res.json({ ok: true });
});

router.get('/:id', async (req, res) => {
  await respond(res, await findDriver(req.params.id));
});

router.get('/:id/documents/:type', async (req, res) => {
  const driver = await findDriver(req.params.id);
  const { type } = req.params;
  const document = Object.hasOwn(DOCUMENT_TYPES, type) && driver.documents?.[type];
  const file = req.query.side === 'back' ? document?.backFile : document?.file;
  if (!file) throw new HttpError(404, 'This document has not been uploaded');
  await sendUpload(res, file);
});

router.post('/:id/documents/:type/review', async (req, res) => {
  const driver = await findDriver(req.params.id);
  verification.reviewDocument(driver, req.params.type, req.body ?? {}, req.admin.email);
  await driver.save();
  await respond(res, driver);
});

router.post('/:id/approve', async (req, res) => {
  const driver = await findDriver(req.params.id);
  verification.approve(driver, req.admin.email);
  // A driver already charged (or exempted on a prior approval, e.g. after a
  // suspension and reinstatement) is never charged again.
  if (driver.onboardingPayment?.status !== 'paid' && driver.onboardingPayment?.status !== 'due') {
    const settings = await getSettings();
    const fee = settings.assignment.driverOnboardingFee;
    driver.onboardingPayment = fee > 0 ? { status: 'due', amount: fee } : { status: 'exempt', amount: 0 };
  }
  await driver.save();
  await respond(res, driver);
});

router.post('/:id/request-changes', async (req, res) => {
  const driver = await findDriver(req.params.id);
  verification.requestChanges(driver, req.body?.note, req.admin.email);
  await driver.save();
  await respond(res, driver);
});

router.post('/:id/reject', async (req, res) => {
  const driver = await findDriver(req.params.id);
  verification.rejectApplication(driver, req.body?.reason, req.admin.email);
  await driver.save();
  await respond(res, driver);
});

/** Returns a driver's open work to the unassigned queue. */
async function releaseJobs(driver, admin) {
  const open = await Job.find({ driver: driver._id, status: { $in: OPEN_JOB } });
  for (const job of open) {
    job.set({ status: 'cancelled', current: false, closedAt: new Date() });
    await job.save();
    await syncFromJob(job, {
      actor: 'admin',
      actorId: admin?._id ?? null,
      note: admin?.email ?? '',
    });
  }
}

router.post('/:id/reverify', async (req, res) => {
  const driver = await findDriver(req.params.id);
  verification.reverify(driver, req.body ?? {}, req.admin.email);
  await driver.save();
  await releaseJobs(driver, req.admin);
  await respond(res, driver);
});

router.post('/:id/active', async (req, res) => {
  if (typeof req.body?.active !== 'boolean') throw new HttpError(400, 'Invalid request');
  const driver = await findDriver(req.params.id);
  if (driver.status === 'pending') throw new HttpError(409, 'Approve this driver first');

  driver.status = req.body.active ? 'approved' : 'blocked';
  driver.online = false;
  driver.location = undefined;
  verification.record(driver, req.admin.email, req.body.active ? 'Activated' : 'Deactivated');
  await driver.save();

  if (!req.body.active) {
    await Session.deleteMany({ driver: driver._id });
    await releaseJobs(driver, req.admin);
  }
  res.json({ ok: true });
});

export default router;
