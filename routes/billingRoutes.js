import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";
import {
  getInvoices,
  syncAllInvoices,
  downloadInvoicePdf,
  createBillingRazorpayOrder,
  completeDemoRazorpayCheckout,
  verifyBillingRazorpayPayment,
  handleRazorpayWebhook,
} from "../controllers/billingController.js";

const router = express.Router();

// Public webhook endpoint (signature verified internally)
router.post("/razorpay/webhook", handleRazorpayWebhook);

// Protected billing endpoints
router.use(authMiddleware, roleMiddleware("admin", "finance_admin", "client"));

router.get("/invoices", getInvoices);
router.post("/invoices/sync", roleMiddleware("admin", "finance_admin"), syncAllInvoices);
router.get("/invoices/:id/pdf", downloadInvoicePdf);
router.post("/razorpay/order", createBillingRazorpayOrder);
router.post("/razorpay/demo-complete", completeDemoRazorpayCheckout);
router.post("/razorpay/verify", verifyBillingRazorpayPayment);

export default router;
