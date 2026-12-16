/**
 * "Add Money" for a laundry driver's one-time onboarding fee: a bank-transfer
 * payment verified by admin, replacing the old online payment gateway. Reuses
 * the company bank details already configured for the other apps' wallet
 * deposits (services/walletDepositService.js).
 */
import { DriverOnboardingDeposit, DEPOSIT_STATUS } from '../models/DriverOnboardingDeposit.js';
import { Driver } from '../models/Driver.js';
import { getDepositSettings } from '../../services/walletDepositService.js';
import { saveFile, removeFile } from '../utils/files.js';
import { HttpError, text } from '../utils/http.js';

const MAX_PENDING = 5;
const UTR_PATTERN = /^[A-Z0-9]{6,30}$/;

const hasCompanyBank = (bank) => !!((bank.accountNumber && bank.ifsc) || bank.upiId || bank.qrImage);

export async function depositSettings() {
  const { companyBank, minAmount } = await getDepositSettings();
  return { companyBank, minAmount, hasCompanyBank: hasCompanyBank(companyBank) };
}

export function publicDeposit(d) {
  return {
    id: String(d._id),
    amount: d.amount,
    utr: d.utr,
    status: d.status,
    adminNote: d.adminNote || '',
    createdAt: d.createdAt,
    reviewedAt: d.reviewedAt || null,
  };
}

export async function createDeposit(driver, { amount, utr, file }) {
  if (driver.onboardingPayment?.status !== 'due') throw new HttpError(409, 'There is no onboarding fee due');

  const amt = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(amt) || amt <= 0) throw new HttpError(400, 'Enter a valid amount');

  const cleanUtr = text(utr).replace(/\s/g, '').toUpperCase();
  if (!UTR_PATTERN.test(cleanUtr)) {
    throw new HttpError(400, 'Enter a valid UTR / transaction ID (6-30 letters or digits)');
  }

  const { companyBank } = await getDepositSettings();
  if (!hasCompanyBank(companyBank)) {
    throw new HttpError(400, 'Company bank details are not set yet. Please try again later.');
  }

  const pending = await DriverOnboardingDeposit.countDocuments({ driver: driver._id, status: DEPOSIT_STATUS.PENDING });
  if (pending >= MAX_PENDING) {
    throw new HttpError(429, 'You already have pending requests. Please wait for admin verification.');
  }
  if (await DriverOnboardingDeposit.exists({ utrLock: cleanUtr })) {
    throw new HttpError(409, 'This UTR / transaction ID is already submitted');
  }

  const receipt = await saveFile(file, `documents/${driver.id}/onboarding-deposits`, { allowPdf: true });
  try {
    return await DriverOnboardingDeposit.create({
      driver: driver._id,
      amount: amt,
      utr: cleanUtr,
      utrLock: cleanUtr,
      receipt,
      history: [{ action: 'submitted', by: driver.id, at: new Date() }],
    });
  } catch (error) {
    await removeFile(receipt);
    if (error?.code === 11000) throw new HttpError(409, 'This UTR / transaction ID is already submitted');
    throw error;
  }
}

export async function listForDriver(driver, { limit = 10 } = {}) {
  const [items, pendingAgg] = await Promise.all([
    DriverOnboardingDeposit.find({ driver: driver._id }).sort({ createdAt: -1 }).limit(limit).lean(),
    DriverOnboardingDeposit.aggregate([
      { $match: { driver: driver._id, status: DEPOSIT_STATUS.PENDING } },
      { $group: { _id: null, amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
  ]);
  return {
    items: items.map(publicDeposit),
    pendingAmount: pendingAgg[0]?.amount ?? 0,
    pendingCount: pendingAgg[0]?.count ?? 0,
  };
}

export async function getOwnReceipt(driver, id) {
  const deposit = await DriverOnboardingDeposit.findOne({ _id: id, driver: driver._id }).lean();
  if (!deposit) throw new HttpError(404, 'Not found');
  return deposit.receipt;
}

export async function getReceiptForAdmin(id) {
  const deposit = await DriverOnboardingDeposit.findById(id).lean();
  if (!deposit) throw new HttpError(404, 'Not found');
  return deposit.receipt;
}

export async function adminList({ status } = {}) {
  const filter = {};
  if (Object.values(DEPOSIT_STATUS).includes(status)) filter.status = status;
  const items = await DriverOnboardingDeposit.find(filter).sort({ createdAt: -1 }).limit(200).populate('driver', 'name phone');
  return items.map((d) => ({
    ...publicDeposit(d),
    driverId: d.driver?.id,
    driverName: d.driver?.name ?? 'Removed driver',
    driverPhone: d.driver?.phone ?? '',
  }));
}

/** Approves the request and clears the driver's onboarding fee. */
export async function approveDeposit(id, { adminEmail }) {
  const now = new Date();
  const deposit = await DriverOnboardingDeposit.findOneAndUpdate(
    { _id: id, status: DEPOSIT_STATUS.PENDING },
    {
      $set: { status: DEPOSIT_STATUS.APPROVED, reviewedBy: adminEmail, reviewedAt: now },
      $push: { history: { action: 'approved', by: adminEmail, at: now } },
    },
    { new: true },
  );
  if (!deposit) throw new HttpError(409, 'This request has already been decided');

  try {
    const driver = await Driver.findById(deposit.driver);
    if (!driver) throw new HttpError(404, 'Driver not found');
    if (driver.onboardingPayment?.status !== 'due') {
      throw new HttpError(409, 'There is no onboarding fee due for this driver anymore');
    }
    driver.set('onboardingPayment.status', 'paid');
    driver.set('onboardingPayment.paidAt', now);
    driver.set('onboardingPayment.reference', `Deposit ${deposit._id}`);
    await driver.save();
    return { deposit, driver };
  } catch (error) {
    await DriverOnboardingDeposit.updateOne(
      { _id: id },
      { $set: { status: DEPOSIT_STATUS.PENDING }, $unset: { reviewedBy: 1, reviewedAt: 1 }, $pop: { history: 1 } },
    );
    throw error;
  }
}

export async function rejectDeposit(id, { adminEmail, note }) {
  const cleanNote = text(note).slice(0, 300);
  if (cleanNote.length < 3) throw new HttpError(400, 'Enter the reason for rejection');
  const now = new Date();
  const rejected = await DriverOnboardingDeposit.findOneAndUpdate(
    { _id: id, status: DEPOSIT_STATUS.PENDING },
    {
      $set: { status: DEPOSIT_STATUS.REJECTED, reviewedBy: adminEmail, reviewedAt: now, adminNote: cleanNote },
      $unset: { utrLock: 1 },
      $push: { history: { action: 'rejected', by: adminEmail, note: cleanNote, at: now } },
    },
    { new: true },
  );
  if (!rejected) throw new HttpError(409, 'This request has already been decided');
  return rejected;
}
