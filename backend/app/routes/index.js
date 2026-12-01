import customerRoute from "./customerAuth.js";
import deliveryRoute from "./deliveryAuth.js";
import driverRoute from "./driverRoutes.js";
import adminRoute from "./adminAuth.js";
import sellerRoute from "./sellerAuth.js";
import categoryRoute from "./categoryRoutes.js";
import laundryCategoryRoute from "./laundryCategoryRoutes.js";
import productRoute from "./productRoutes.js";
import cartRoute from "./cartRoutes.js";
import wishlistRoute from "./wishlistRoutes.js";
import orderRoute from "./orderRoutes.js";
import paymentRoute from "./paymentRoutes.js";
import notificationRoute from "./notificationRoutes.js";
import pushRoute from "./pushRoutes.js";
import ticketRoute from "./ticketRoutes.js";
import reviewRoute from "./reviewRoutes.js";
import faqRoute from "./faqRoutes.js";
import experienceRoute from "./experienceRoutes.js";
import offerRoute from "./offerRoutes.js";
import couponRoute from "./couponRoutes.js";
import settingsRoute from "./settingsRoutes.js";
import mapsRoute from "./mapsRoutes.js";
import mediaRoute from "./mediaRoutes.js";
import healthRoute from "./healthRoutes.js";
import metricsRoute from "./metricsRoutes.js";
import bestsellerRoute from "./bestsellerRoutes.js";
import authOtpRoute from "../modules/otp/otp.routes.js";
import employeeRoute from "./employeeRoutes.js";
import translationRoute from "./translationRoutes.js";
import legalPageRoute from "./legalPageRoutes.js";
import festivalDealsRoute from "./festivalDealsRoutes.js";
import shiprocketRoute from "./shiprocketRoutes.js";
import mlmRoute from "./mlmRoutes.js";
import posRoute from "./posRoutes.js";

import express from "express";

const setupRoutes = (app) => {
    const router = express.Router();

    // Health and metrics endpoints (no /api prefix for standard paths)
    app.use("/api/health", healthRoute);
    app.use("/api/metrics", metricsRoute);
    app.use("/api/bestsellers", bestsellerRoute);

    router.use("/customer", customerRoute);
    router.use("/delivery", deliveryRoute);
    router.use("/driver", driverRoute);
    // categoryRoute is mounted twice on purpose:
    //   /admin/categories → admin category management (auth enforced inside the router)
    //   /categories       → public category browsing (read-only handlers)
    // Same router, two URL surfaces. Do not deduplicate without coordinated frontend changes.
    router.use("/admin/categories", categoryRoute);
    router.use("/admin/laundry-categories", laundryCategoryRoute);
    router.use("/admin", adminRoute);
    router.use("/seller", sellerRoute);
    router.use("/settings", settingsRoute);
    router.use("/categories", categoryRoute);
    router.use("/laundry-categories", laundryCategoryRoute);
    router.use("/products", productRoute);
    router.use("/cart", cartRoute);
    router.use("/wishlist", wishlistRoute);
    router.use("/orders", orderRoute);
    router.use("/payments", paymentRoute);
    router.use("/maps", mapsRoute);
    router.use("/media", mediaRoute);
    // experienceRoute, offerRoute, couponRoute are mounted at "/" intentionally:
    // each of these routers declares ABSOLUTE paths internally (e.g.
    //   router.get("/experience", ...), router.get("/offers", ...),
    //   router.get("/admin-offers", ...), router.get("/admin/coupons", ...))
    // Mounting them under an explicit prefix would double the path
    // ("/offers/offers", etc.) and break every existing frontend caller.
    // The right cleanup is to rewrite each router to use a relative prefix
    // and update the frontend in the same PR. Until then, keep the "/" mount.
    router.use("/", experienceRoute);
    router.use("/", offerRoute);
    router.use("/", couponRoute);
    router.use("/notifications", notificationRoute);
    router.use("/auth/otp", authOtpRoute);
    router.use("/push", pushRoute);
    router.use("/tickets", ticketRoute);
    router.use("/reviews", reviewRoute);
    router.use("/admin/faqs", faqRoute);
    router.use("/public/faqs", faqRoute); // For public access without admin prefix
    router.use("/employees", employeeRoute);
    router.use("/translate", translationRoute);
    router.use("/legal", legalPageRoute);
    router.use("/festival-deals", festivalDealsRoute);
    router.use("/shiprocket", shiprocketRoute);
    router.use("/mlm", mlmRoute);
    router.use("/pos", posRoute);

    app.use("/api", router);
}
export default setupRoutes;
