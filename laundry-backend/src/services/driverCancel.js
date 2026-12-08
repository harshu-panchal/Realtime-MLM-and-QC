// A driver giving a trip back after accepting it: a pickup before the clothes
// are collected, or a return delivery before the shop hands the clothes over.
// The trip returns to the seller's assignment workflow, and the admin's daily
// limit applies.
const mongoose = require('mongoose');
const { Job } = require('../models/Job');
const { Order, STAGE } = require('../models/Order');
const { JobEvent } = require('../models/JobEvent');
const { getSettings } = require('../models/Settings');
const { syncFromJob } = require('./orders');
const { logEvent } = require('./assignment');
const { dayKey, atTime } = require('../utils/time');
const { HttpError, text } = require('../utils/http');

const ACTION = 'driver_cancelled';

/** How many bookings this driver has given back today (India time). */
const cancelledToday = (driver) =>
  JobEvent.countDocuments({ driver: driver._id, action: ACTION, at: { $gte: atTime(dayKey()) } });

async function cancel(driver, jobId, rawReason) {
  if (!mongoose.isValidObjectId(jobId)) throw new HttpError(404, 'Job not found');
  const reason = text(rawReason);
  if (reason.length < 3 || reason.length > 200) throw new HttpError(400, 'Tell us why you cannot do this trip');

  const job = await Job.findOne({ _id: jobId, driver: driver._id });
  if (!job) throw new HttpError(404, 'Job not found');
  if (job.status !== 'assigned') throw new HttpError(409, 'This job is not open any more');
  const order = await Order.findOne({ code: job.orderId });
  if (job.type === 'pickup') {
    if (!order || order.stage > STAGE.PICKUP_ASSIGNED) {
      throw new HttpError(409, 'The clothes are already with you. Take them to the shop.');
    }
  } else {
    // Only a return the seller arranges goes back to the seller; others use the helpline.
    if (!order?.returnAssignment?.state) throw new HttpError(409, 'Call the partner helpline to give back a delivery.');
    if (order.shopHandedAt || ['picked_up', 'heading_to_drop', 'arrived_at_drop'].includes(job.tripStatus)) {
      throw new HttpError(409, 'The clothes are already with you. Deliver them, or call the partner helpline.');
    }
  }

  const { driverCancelLimitPerDay: limit } = (await getSettings()).assignment;
  if ((await cancelledToday(driver)) >= limit) {
    throw new HttpError(
      409,
      limit === 0 ? 'Giving back a booking is switched off. Call the partner helpline.' : `You can give back ${limit} bookings a day, and you have reached that limit.`,
    );
  }

  // Only a job still assigned to this driver can be given back, and only once.
  const closed = await Job.findOneAndUpdate(
    { _id: job._id, driver: driver._id, status: 'assigned' },
    { status: 'cancelled', current: false, closedAt: new Date() },
    { returnDocument: 'after' },
  );
  if (!closed) throw new HttpError(409, 'This job is not open any more');

  await logEvent(job.orderId, ACTION, { job: closed, driver, actorType: 'driver', actorId: driver._id, note: reason, leg: job.type });
  await syncFromJob(closed, { actor: 'driver', actorId: driver._id, note: reason });
  return closed;
}

module.exports = { cancel, cancelledToday, ACTION };
