
import express from "express";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

import {
  createAdRequest,
  getMyAdRequests,
  getAllAdRequests,
  updateAdRequestStatus,
} from "../controllers/adRequestController.js";

const router = express.Router();

router.use(authMiddleware);

// PARTNER ROUTES
router.post(
  "/",
  roleMiddleware("partner"),
  createAdRequest
);

router.get(
  "/my-requests",
  roleMiddleware("partner"),
  getMyAdRequests
);

// ADMIN ROUTES
router.get(
  "/",
  roleMiddleware("admin"),
  getAllAdRequests
);

router.put(
  "/:id",
  roleMiddleware("admin"),
  updateAdRequestStatus
);

export default router;
