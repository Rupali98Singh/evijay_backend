
import express from "express";

import {
  addPayment,
  getPayments,
  updatePayment,
  deletePayment,
  getPaymentInvoice,
  getPaymentReceiptPdf,
} from "../controllers/paymentController.js";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

const router = express.Router();

router.get(
  "/:id/invoice",
  authMiddleware,
  roleMiddleware("admin", "finance_admin", "client"),
  getPaymentInvoice
);

router.get(
  "/:id/pdf",
  authMiddleware,
  roleMiddleware("admin", "finance_admin", "client"),
  getPaymentReceiptPdf
);

router.use(authMiddleware, roleMiddleware("admin"));

router.post("/", addPayment);
router.get("/", getPayments);
router.put("/:id", updatePayment);
router.delete("/:id", deletePayment);

export default router;
