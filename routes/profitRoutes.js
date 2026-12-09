import express from "express";
import { getProfitSummary, getSuggestedRate } from "../controllers/profitController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

const router = express.Router();

// Super admin / admin and finance admin (read only) can see profit.
router.use(authMiddleware, roleMiddleware("admin"));
router.get("/summary", getProfitSummary);
router.get("/suggest-rate/:campaignId", getSuggestedRate);

export default router;
