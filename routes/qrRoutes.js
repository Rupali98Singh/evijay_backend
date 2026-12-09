import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";
import {
  getPublicQrCampaign,
  recordPublicQrEvent,
  redirectQrScan,
  getCampaignQrImage,
  getCampaignQrPosterPdf,
  getCampaignVehicleStickersPdf,
  getQrReports,
  getCampaignQrLeads,
  markQrEventRedeemed,
  updateCampaignQrRoi,
} from "../controllers/qrController.js";

const router = express.Router();

// Public QR endpoints (for customers scanning Stepney covers)
router.get("/public/:code", getPublicQrCampaign);
router.post("/public/:code/event", recordPublicQrEvent);
router.get("/go/:code", redirectQrScan);

// Authenticated QR & ROI endpoints (Admin & Client with strict isolation)
router.use(authMiddleware, roleMiddleware("admin", "client"));

router.get("/reports", getQrReports);
router.get("/campaigns/:campaignId/image", getCampaignQrImage);
router.get("/campaigns/:campaignId/poster", getCampaignQrPosterPdf);
router.get("/campaigns/:campaignId/vehicle-stickers", getCampaignVehicleStickersPdf);
router.get("/campaigns/:campaignId/leads", getCampaignQrLeads);
router.post("/events/:eventId/redeem", markQrEventRedeemed);
router.put("/campaigns/:campaignId/roi-metrics", updateCampaignQrRoi);

export default router;
