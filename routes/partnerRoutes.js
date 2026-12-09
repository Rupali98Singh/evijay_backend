
import express from "express";

import {
  addPartner,
  registerPartnerPublic,
  getPartners,
  getPartnerHistory,
  getMyPartnerProfile,
  updatePartner,
  deletePartner,
  recordGpsConsent,
} from "../controllers/partnerController.js";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

const router = express.Router();

// PUBLIC: Partner self-registration (pending admin approval)
router.post("/register", registerPartnerPublic);

// PARTNER: Get own profile and vehicle details
router.get(
  "/me",
  authMiddleware,
  roleMiddleware("partner"),
  getMyPartnerProfile
);

router.post(
  "/me/gps-consent",
  authMiddleware,
  roleMiddleware("partner"),
  recordGpsConsent
);

// ADMIN: Add Partner
router.post(
  "/",
  authMiddleware,
  roleMiddleware("admin"),
  addPartner
);

// ADMIN: Get All Partners
router.get(
  "/",
  authMiddleware,
  roleMiddleware("admin"),
  getPartners
);

// ADMIN: Get Partner Full History
router.get(
  "/:id/history",
  authMiddleware,
  roleMiddleware("admin"),
  getPartnerHistory
);

// ADMIN: Update Partner
router.put(
  "/:id",
  authMiddleware,
  roleMiddleware("admin"),
  updatePartner
);

// ADMIN: Delete Partner
router.delete(
  "/:id",
  authMiddleware,
  roleMiddleware("admin"),
  deletePartner
);

export default router;
