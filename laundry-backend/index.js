// .env.local is not committed, so private keys go there. Its values win.
require('dotenv').config({ path: ['.env.local', '.env'] });

const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { connectDB } = require('./src/config/db');
const { isOtpDemoMode, DEMO_OTP } = require('./src/config/env');
const { notFound, errorHandler } = require('./src/middleware/errors');
const { HttpError } = require('./src/utils/http');
const driverRoutes = require('./src/routes/driver');
const adminRoutes = require('./src/routes/admin');
const { Job } = require('./src/models/Job');
const { Offer } = require('./src/models/Offer');
const { OfferRedemption } = require('./src/models/OfferRedemption');
const { Category } = require('./src/models/Category');
const { Subcategory } = require('./src/models/Subcategory');
const { SellerService } = require('./src/models/SellerService');
const { ZoneBroadcast, ZoneBroadcastResponse } = require('./src/models/ZoneBroadcast');
const { SellerDriverLink } = require('./src/models/SellerDriverLink');
const { AssignmentTask } = require('./src/models/AssignmentTask');
const { categoryMediaRouter, subcategoryMediaRouter } = require('./src/routes/categoryMedia');
const { startDispatcher } = require('./src/services/dispatch');
const { startAssignmentScheduler } = require('./src/services/assignment');
const { startNotifier } = require('./src/services/notifier');
const { expireStaleReservations } = require('./src/services/offerService');
const { customerOfferRouter } = require('./src/routes/offerRoutes');

const app = express();
const PORT = Number(process.env.PORT) || 5001;

app.use(cors());
app.use(express.json());

let dbReadyPromise = null;

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    dbConnected: mongoose.connection.readyState === 1,
  });
});

// Bind HTTP early to avoid Vite proxy ECONNREFUSED during startup, while waiting for DB readiness.
app.use('/api', async (_req, _res, next) => {
  if (mongoose.connection.readyState === 1) return next();
  if (dbReadyPromise) await dbReadyPromise;
  if (mongoose.connection.readyState !== 1) {
    return next(new HttpError(503, 'Database unavailable. Try again shortly.'));
  }
  return next();
});

app.use('/api/driver', driverRoutes);
app.use('/api/seller', require('./src/routes/seller'));
app.use('/api/admin', adminRoutes);
app.use('/api/customer', require('./src/routes/customer'));
app.use('/api/offers', customerOfferRouter);
app.use('/api/banners', require('./src/routes/banners'));
app.use('/api/categories', categoryMediaRouter);
app.use('/api/subcategories', subcategoryMediaRouter);
app.use('/api/content', require('./src/routes/content').router);
app.use(notFound);
app.use(errorHandler);

function startServer() {
  // Bind the port immediately so Vite proxy calls never hit ECONNREFUSED during DB handshake.
  app.listen(PORT, () => {
    console.log(`Server listening on http://localhost:${PORT}`);
    if (isOtpDemoMode()) {
      console.warn(`OTP demo mode is ON: every login OTP is ${DEMO_OTP}. Never use this in production.`);
    }
  });

  dbReadyPromise = connectDB()
    .then(() => {
      startDispatcher();
      startAssignmentScheduler();
      startNotifier().catch((err) => console.error('Notifications did not start:', err.message));
      const timer = setInterval(() => {
        expireStaleReservations().catch((err) => console.error('Offer sweep error:', err.message));
      }, 60_000);
      timer.unref();
      // Replaces job and offer indexes left by earlier versions without delaying API readiness.
      Promise.all([
        Job.syncIndexes(),
        Offer.syncIndexes(),
        OfferRedemption.syncIndexes(),
        Category.syncIndexes(),
        Subcategory.syncIndexes(),
        SellerService.syncIndexes(),
        // The broadcast lock (one running broadcast per booking) is a unique index.
        ZoneBroadcast.syncIndexes(),
        ZoneBroadcastResponse.syncIndexes(),
        SellerDriverLink.syncIndexes(),
        AssignmentTask.syncIndexes(),
      ]).catch((err) => {
        console.error('Index sync failed:', err.message);
      });
    })
    .catch((err) => {
      // Log without crashing so health checks and tests report DB status cleanly.
      console.error('MongoDB connection failed:', err.message);
    });
}

startServer();
