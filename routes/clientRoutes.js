
import express from "express";

import {
  addClient,
  getClients,
  updateClient,
  deleteClient,
  getClientDashboard,
  getClientCampaigns,
  getClientVehicles,
  getClientBilling,
  getClientCampaignInvoice,
  getClientVehicleDetail,
  getClientUsers,
  addClientUser,
  resetClientUserPassword,
  getClientCampaignRequests,
  createClientCampaignRequest,
} from "../controllers/clientController.js";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

const router = express.Router();

router.use(authMiddleware);

router.get("/dashboard", roleMiddleware("client"), getClientDashboard);
router.get("/campaigns", roleMiddleware("client"), getClientCampaigns);
router.get("/campaign-requests", roleMiddleware("client"), getClientCampaignRequests);
router.post("/campaign-requests", roleMiddleware("client"), createClientCampaignRequest);
router.get("/vehicles", roleMiddleware("client"), getClientVehicles);
router.get("/vehicles/:assignmentId", roleMiddleware("client"), getClientVehicleDetail);
router.get("/billing", roleMiddleware("client"), getClientBilling);
router.get("/campaigns/:campaignId/invoice", roleMiddleware("client"), getClientCampaignInvoice);
router.get("/reports", roleMiddleware("client"), getClientCampaigns);

// Add Client
router.post("/", roleMiddleware("admin"), addClient);

// Get All Clients
router.get("/", roleMiddleware("admin"), getClients);

// Update Client
router.put("/:id", roleMiddleware("admin"), updateClient);
router.get("/:id/users", roleMiddleware("admin"), getClientUsers);
router.post("/:id/users", roleMiddleware("admin"), addClientUser);
router.post("/:id/users/:userId/reset-password", roleMiddleware("admin"), resetClientUserPassword);

// Delete Client
router.delete("/:id", roleMiddleware("admin"), deleteClient);

export default router;
