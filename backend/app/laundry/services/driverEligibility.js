/**
 * Whether a driver can take a pickup. Being online is not enough: the driver
 * must also be approved, free at that time, and under their workload limit.
 */
import { Job } from '../models/Job.js';
import { OPEN_JOB } from './orders.js';
import { licenceExpiry } from './verification.js';

/** Open jobs per driver id, as a Map of id -> jobs. */
async function openJobsByDriver(driverIds) {
  const jobs = await Job.find({ driver: { $in: driverIds }, status: { $in: OPEN_JOB } }).select(
    'driver type day slotLabel',
  );
  const byDriver = new Map();
  for (const job of jobs) {
    const key = String(job.driver);
    byDriver.set(key, [...(byDriver.get(key) ?? []), job]);
  }
  return byDriver;
}

/**
 * The reason a driver cannot take a trip (`leg`: pickup or delivery) on `day`
 * in `slotLabel`, or null. `open` is that driver's open jobs.
 */
function whyNot(driver, { open = [], day, slotLabel, maxActive, needOnline = true, leg = 'pickup', allowSameSlot = false }) {
  if (driver.status !== 'approved') return driver.status === 'blocked' ? 'Suspended' : 'Not verified yet';
  if (driver.laundryEnabled === false) return 'Laundry trips are switched off';
  if (licenceExpiry(driver).expired) return 'Driving licence expired';
  if (needOnline && !driver.online) return 'Offline';
  if (open.length >= maxActive) return 'Has too many active bookings';
  if (
    !allowSameSlot &&
    slotLabel &&
    open.some((job) => job.type === leg && job.day === day && job.slotLabel === slotLabel)
  ) {
    return `Has another ${leg} in this time slot`;
  }
  return null;
}

export { openJobsByDriver, whyNot };
