// A driver giving a pickup back after accepting it. The booking returns to the
// seller's assignment workflow, and the admin's daily limit applies.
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
  if (reason.length < 3 || reason.length > 200) throw new HttpError(400, 'Tell us why you cannot do this pickup');

  const job = await Job.findOne({ _id: jobId, driver: driver._id });
  if (!job) throw new HttpError(404, 'Job not found');
  if (job.status !== 'assigned') throw new HttpError(409, 'This job is not open any more');
  if (job.type !== 'pickup') throw new HttpError(409, 'Call the partner helpline to give back a delivery.');
  const order = await Order.findOne({ code: job.orderId });
  if (!order || order.stage > STAGE.PICKUP_ASSIGNED) {
    throw new HttpError(409, 'The clothes are already with you. Take them to the shop.');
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

  await logEvent(job.orderId, ACTION, { job: closed, driver, actorType: 'driver', actorId: driver._id, note: reason });
  await syncFromJob(closed, { actor: 'driver', actorId: driver._id, note: reason });
  return closed;
}

module.exports = { cancel, cancelledToday, ACTION };
