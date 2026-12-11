/**
 * The laundry module: its API, mounted in-process by the main API's laundry
 * gateway (app/routes/laundryGatewayRoutes.js), and its background loops.
 *
 * Laundry data is in the main database, in the laundry_* collections, and uses
 * the main mongoose connection (app/core/startup.js).
 */
import express from 'express';
import mongoose from 'mongoose';
import { notFound, errorHandler } from './middleware/errors.js';
import { HttpError } from './utils/http.js';
import { isOtpDemoMode, DEMO_OTP } from './config/env.js';
import driverRoutes from './routes/driver/index.js';
import sellerRoutes from './routes/seller/index.js';
import adminRoutes from './routes/admin/index.js';
import customerRoutes from './routes/customer/index.js';
import bannerRoutes from './routes/banners.js';
import { router as contentRoutes } from './routes/content.js';
import { customerOfferRouter } from './routes/offerRoutes.js';
import { categoryMediaRouter, subcategoryMediaRouter } from './routes/categoryMedia.js';
import { Job } from './models/Job.js';
import { Offer } from './models/Offer.js';
import { OfferRedemption } from './models/OfferRedemption.js';
import { Category } from './models/Category.js';
import { Subcategory } from './models/Subcategory.js';
import { SellerService } from './models/SellerService.js';
import { ZoneBroadcast, ZoneBroadcastResponse } from './models/ZoneBroadcast.js';
import { SellerDriverLink } from './models/SellerDriverLink.js';
import { AssignmentTask } from './models/AssignmentTask.js';
import { startDispatcher } from './services/dispatch.js';
import { startAssignmentScheduler } from './services/assignment.js';
import { startNotifier } from './services/notifier.js';
import { expireStaleReservations } from './services/offerService.js';
import { startSubscriptionJob } from './services/subscriptionJob.js';

const OFFER_SWEEP_MS = 60_000;

/**
 * The laundry API. Paths are the laundry service's own (/api/admin/..., /api/driver/...);
 * the gateway maps the public /api/laundry-* paths onto them.
 */
export const laundryRouter = express.Router();

laundryRouter.use(express.json());
laundryRouter.use((_req, _res, next) => {
  if (mongoose.connection.readyState === 1) return next();
  return next(new HttpError(503, 'Database unavailable. Try again shortly.'));
});
laundryRouter.use('/api/driver', driverRoutes);
laundryRouter.use('/api/seller', sellerRoutes);
laundryRouter.use('/api/admin', adminRoutes);
laundryRouter.use('/api/customer', customerRoutes);
laundryRouter.use('/api/offers', customerOfferRouter);
laundryRouter.use('/api/banners', bannerRoutes);
laundryRouter.use('/api/categories', categoryMediaRouter);
laundryRouter.use('/api/subcategories', subcategoryMediaRouter);
laundryRouter.use('/api/content', contentRoutes);
laundryRouter.use(notFound);
laundryRouter.use(errorHandler);

if (isOtpDemoMode()) {
  console.warn(`Laundry OTP demo mode is ON: every laundry login OTP is ${DEMO_OTP}. Never use this in production.`);
}

/**
 * Laundry's background loops: automatic driver dispatch, assignment windows and
 * broadcasts, notifications and the offer-reservation sweep. Each loop assumes it
 * is the only one running, so this is started by the scheduler role only (one
 * instance), after MongoDB is connected.
 */
export function startLaundryBackground() {
  startDispatcher();
  startAssignmentScheduler();
  startNotifier().catch((err) => console.error('Laundry notifications did not start:', err.message));
  startSubscriptionJob();
  const timer = setInterval(() => {
    expireStaleReservations().catch((err) => console.error('Laundry offer sweep error:', err.message));
  }, OFFER_SWEEP_MS);
  timer.unref();

  // Replaces indexes left by earlier versions. The broadcast lock (one running
  // broadcast per booking) is a unique index, so this matters.
  Promise.all(
    [
      Job,
      Offer,
      OfferRedemption,
      Category,
      Subcategory,
      SellerService,
      ZoneBroadcast,
      ZoneBroadcastResponse,
      SellerDriverLink,
      AssignmentTask,
    ].map((model) => model.syncIndexes()),
  ).catch((err) => console.error('Laundry index sync failed:', err.message));
}
