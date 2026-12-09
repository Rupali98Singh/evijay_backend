
import express from "express";

import {
  addAssignment,
  addBulkAssignments,
  getAssignments,
  getMyAssignments,
  updateAssignment,
  replaceAssignment,
  deleteAssignment,
  uploadInstallationPhoto,
  verifyInstallationPhoto,
} from "../controllers/assignmentController.js";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

const router = express.Router();

// Login required
router.use(authMiddleware);

// ADMIN ROUTES
router.post("/bulk", roleMiddleware("admin"), addBulkAssignments);
router.post("/", roleMiddleware("admin"), addAssignment);
router.get("/", roleMiddleware("admin"), getAssignments);
router.put("/:id", roleMiddleware("admin"), updateAssignment);
router.post("/:id/replace", roleMiddleware("admin"), replaceAssignment);
router.delete("/:id", roleMiddleware("admin"), deleteAssignment);

// PARTNER: Get own current and previous ads
router.get(
  "/my-assignments",
  roleMiddleware("partner"),
  getMyAssignments
);

// PARTNER: Upload installation photo
router.post(
  "/:id/installation-photo",
  roleMiddleware("partner"),
  uploadInstallationPhoto
);

// ADMIN: Verify installation photo
router.put(
  "/:id/verify-installation-photo",
  roleMiddleware("admin", "operations_admin"),
  verifyInstallationPhoto
);

export default router;
