
import express from "express";

import {
  addCampaign,
  getCampaigns,
  updateCampaign,
  deleteCampaign,
  getCampaignRequests,
  reviewCampaignRequest,
} from "../controllers/campaignController.js";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

const router = express.Router();

router.use(authMiddleware, roleMiddleware("admin"));

router.get("/requests", getCampaignRequests);
router.put("/requests/:id/review", reviewCampaignRequest);

router.post("/", addCampaign);
router.get("/", getCampaigns);
router.put("/:id", updateCampaign);
router.delete("/:id", deleteCampaign);

export default router;
