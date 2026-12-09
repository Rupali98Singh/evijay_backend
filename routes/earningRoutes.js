
import express from "express";

import {
  addEarning,
  getEarnings,
  getMyEarnings,
  updateEarning,
  deleteEarning,
  accrueAssignmentEarning,
  accrueAllEarnings,
  createPayoutBatch,
  getPayoutBatches,
  reconcilePayoutBatch,
} from "../controllers/earningController.js";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

const router = express.Router();

// PARTNER: Get own earnings
router.get(
  "/my-earnings",
  authMiddleware,
  roleMiddleware("partner"),
  getMyEarnings
);

// ADMIN: Earnings management
router.use(authMiddleware, roleMiddleware("admin"));

router.post("/", addEarning);
router.post("/accrue/:assignmentId", accrueAssignmentEarning);
router.post("/accrue-all", accrueAllEarnings);
router.post("/payout-batch", createPayoutBatch);
router.get("/payout-batches", getPayoutBatches);
router.put("/payout-batches/:id/reconcile", reconcilePayoutBatch);
router.get("/", getEarnings);
router.put("/:id", updateEarning);
router.delete("/:id", deleteEarning);

export default router;
