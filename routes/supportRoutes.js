
import express from "express";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

import {
  createTicket,
  getTickets,
  getSupportAssignees,
  addTicketActivity,
  updateTicketStatus,
  deleteTicket,
} from "../controllers/supportController.js";

const router = express.Router();

router.use(authMiddleware);

// ADMIN + PARTNER
router.post(
  "/",
  roleMiddleware("admin", "partner", "client"),
  createTicket
);

router.get(
  "/",
  roleMiddleware("admin", "partner", "client"),
  getTickets
);

router.get(
  "/assignees",
  roleMiddleware("admin", "operations_admin"),
  getSupportAssignees
);

router.post(
  "/:id/activity",
  roleMiddleware("admin", "operations_admin", "support_staff", "partner", "client"),
  addTicketActivity
);

router.put(
  "/:id",
  roleMiddleware("admin", "operations_admin", "support_staff"),
  updateTicketStatus
);

router.delete(
  "/:id",
  roleMiddleware("admin"),
  deleteTicket
);

export default router;
