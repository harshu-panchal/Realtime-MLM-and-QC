import express from "express";
import multer from "multer";
import { verifyToken, allowRoles } from "../middleware/authMiddleware.js";
import {
  getLaundryCategories,
  createLaundryCategory,
  updateLaundryCategory,
  deleteLaundryCategory,
} from "../controller/laundryCategoryController.js";

const storage = multer.memoryStorage();
const upload = multer({ storage });

const router = express.Router();

// Public & Admin read route (controller scopes to active-only on public mount)
router.get("/", getLaundryCategories);

// Admin write routes
router.post(
  "/",
  verifyToken,
  allowRoles("admin"),
  upload.single("image"),
  createLaundryCategory,
);

router.put(
  "/:id",
  verifyToken,
  allowRoles("admin"),
  upload.single("image"),
  updateLaundryCategory,
);

router.delete(
  "/:id",
  verifyToken,
  allowRoles("admin"),
  deleteLaundryCategory,
);

export default router;
