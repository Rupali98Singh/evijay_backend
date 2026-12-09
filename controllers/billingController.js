import crypto from "crypto";
import Invoice from "../models/Invoice.js";
import Campaign from "../models/Campaign.js";
import Client from "../models/Client.js";
import Payment from "../models/Payment.js";
import {
  ensureCampaignInvoice,
  generateInvoicePdfBuffer,
} from "../utils/invoiceService.js";
import {
  createDemoPaymentSignature,
  createRazorpayOrder,
  verifyPaymentAttempt,
  verifyRazorpayWebhookSignature,
} from "../utils/razorpay.js";
import { addAuditLog } from "../utils/audit.js";
import { notifyClientUsersSafely } from "../utils/notify.js";

const getClientRecord = async (user) => {
  if (user.clientId) {
    const c = await Client.findById(user.clientId);
    if (c) return c;
  }
  return Client.findOne({ email: String(user.email || "").toLowerCase().trim() });
};

const syncInvoicesForCampaigns = async (campaigns) => {
  const results = [];
  for (const campaign of campaigns) {
    const inv = await ensureCampaignInvoice(campaign);
    if (inv) results.push(inv);
  }
  return results;
};

// GET /api/billing/invoices (Admin sees all; Client sees own only)
export const getInvoices = async (req, res) => {
  try {
    let campaignFilter = {};
    let invoiceFilter = {};

    if (req.user.role === "client") {
      const client = await getClientRecord(req.user);
      if (!client) {
        return res.status(404).json({ success: false, message: "Client account not found" });
      }
      campaignFilter = { clientId: client._id };
      invoiceFilter = { clientId: client._id };
    }

    const campaigns = await Campaign.find(campaignFilter);
    await syncInvoicesForCampaigns(campaigns);

    const invoices = await Invoice.find(invoiceFilter).sort({ createdAt: -1 }).lean();
    const pendingAlerts = invoices
      .filter((inv) => ["Unpaid", "Partial", "Overdue"].includes(inv.status) && inv.balanceDue > 0)
      .map((inv) => ({
        invoiceId: inv._id,
        invoiceNumber: inv.invoiceNumber,
        campaignId: inv.campaignId,
        campaignName: inv.campaignName,
        clientName: inv.clientName,
        balanceDue: inv.balanceDue,
        dueDate: inv.dueDate,
        status: inv.status,
      }));

    return res.status(200).json({
      success: true,
      invoices,
      pendingAlerts,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/billing/invoices/sync (Admin / Finance Admin)
export const syncAllInvoices = async (req, res) => {
  try {
    const campaigns = await Campaign.find();
    const synced = await syncInvoicesForCampaigns(campaigns);
    return res.status(200).json({
      success: true,
      message: `Synchronized ${synced.length} campaign invoices`,
      count: synced.length,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/billing/invoices/:id/pdf (Downloadable PDF Invoice)
export const downloadInvoicePdf = async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, message: "Invoice not found" });
    }

    if (req.user.role === "client") {
      const client = await getClientRecord(req.user);
      if (!client || !invoice.clientId.equals(client._id)) {
        return res.status(403).json({ success: false, message: "Access denied" });
      }
    }

    const [campaign, client, payments] = await Promise.all([
      Campaign.findById(invoice.campaignId).lean(),
      Client.findById(invoice.clientId).lean(),
      Payment.find({ campaignId: invoice.campaignId, status: { $ne: "Voided" } })
        .sort({ date: -1 })
        .lean(),
    ]);

    const pdfBuffer = await generateInvoicePdfBuffer({
      invoice,
      campaign,
      client,
      payments,
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${invoice.invoiceNumber}.pdf"`
    );
    return res.send(pdfBuffer);
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/billing/razorpay/order
export const createBillingRazorpayOrder = async (req, res) => {
  try {
    if (req.user.role === "client" && req.user.clientRole === "viewer") {
      return res.status(403).json({ success: false, message: "Viewer role cannot initiate payments" });
    }

    const { invoiceId, campaignId, amount } = req.body || {};
    let invoice = invoiceId ? await Invoice.findById(invoiceId) : null;
    if (!invoice && campaignId) {
      const campaign = await Campaign.findById(campaignId);
      if (campaign) invoice = await ensureCampaignInvoice(campaign);
    }

    if (!invoice) {
      return res.status(404).json({ success: false, message: "Invoice not found" });
    }

    if (req.user.role === "client") {
      const client = await getClientRecord(req.user);
      if (!client || !invoice.clientId.equals(client._id)) {
        return res.status(403).json({ success: false, message: "Access denied" });
      }
    }

    if (invoice.balanceDue <= 0) {
      return res.status(409).json({ success: false, message: "This invoice is already fully paid" });
    }

    const payAmount = amount !== undefined && amount !== "" ? Number(amount) : invoice.balanceDue;
    if (!Number.isFinite(payAmount) || payAmount <= 0 || payAmount > invoice.balanceDue + 0.01) {
      return res.status(400).json({
        success: false,
        message: `Payment amount must be between ₹1 and ₹${invoice.balanceDue}`,
      });
    }

    const order = await createRazorpayOrder({
      amountInRupees: payAmount,
      receipt: invoice.invoiceNumber,
      notes: {
        invoiceId: String(invoice._id),
        campaignId: String(invoice.campaignId),
        clientId: String(invoice.clientId),
      },
    });

    const demoSignature =
      order.mode === "demo"
        ? createDemoPaymentSignature({
            orderId: order.orderId,
            paymentId: `pay_demo_${crypto.randomBytes(6).toString("hex")}`,
          })
        : null;

    return res.status(200).json({
      success: true,
      order: {
        ...order,
        amountInRupees: payAmount,
        invoiceId: invoice._id,
        invoiceNumber: invoice.invoiceNumber,
        campaignName: invoice.campaignName,
        clientName: invoice.clientName,
        clientEmail: invoice.clientEmail,
      },
      // In demo mode only, provide a helper payload when keys are absent so local verification works end-to-end.
      ...(demoSignature ? { demoHint: "Razorpay keys not configured; test checkout simulation active." } : {}),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/billing/razorpay/simulate-demo-payment (dev/demo only when keys are not configured)
export const completeDemoRazorpayCheckout = async (req, res) => {
  try {
    if (process.env.NODE_ENV === "production") {
      return res.status(403).json({ success: false, message: "Demo checkout is disabled in production" });
    }
    const { orderId } = req.body || {};
    if (!orderId || !String(orderId).startsWith("order_demo_")) {
      return res.status(400).json({ success: false, message: "Invalid demo order ID" });
    }
    const paymentId = `pay_demo_${crypto.randomBytes(6).toString("hex")}`;
    const signature = createDemoPaymentSignature({ orderId, paymentId });
    return res.status(200).json({
      success: true,
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
      mode: "demo",
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/billing/razorpay/verify
export const verifyBillingRazorpayPayment = async (req, res) => {
  try {
    const {
      invoiceId,
      amountInRupees,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      mode = "live",
    } = req.body || {};

    const invoice = await Invoice.findById(invoiceId);
    if (!invoice) {
      return res.status(404).json({ success: false, message: "Invoice not found" });
    }

    if (req.user.role === "client") {
      const client = await getClientRecord(req.user);
      if (!client || !invoice.clientId.equals(client._id)) {
        return res.status(403).json({ success: false, message: "Access denied" });
      }
    }

    const valid = verifyPaymentAttempt({
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      signature: razorpay_signature,
      mode,
    });
    if (!valid) {
      return res.status(400).json({
        success: false,
        message: "Payment signature verification failed",
      });
    }

    const existing = await Payment.findOne({ razorpayPaymentId: razorpay_payment_id });
    if (existing) {
      return res.status(200).json({
        success: true,
        message: "Payment already verified",
        payment: existing,
        invoice,
      });
    }

    const paidAmount = Number(amountInRupees || invoice.balanceDue);
    const payment = await Payment.create({
      clientId: invoice.clientId,
      campaignId: invoice.campaignId,
      invoiceId: invoice._id,
      client: invoice.clientName,
      campaign: invoice.campaignName,
      amount: paidAmount,
      date: new Date(),
      method: "Razorpay",
      status: "Paid",
      transactionReference: razorpay_payment_id,
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      razorpaySignature: razorpay_signature,
      statusHistory: [
        {
          status: "Paid",
          changedBy: req.user._id,
          transactionReference: razorpay_payment_id,
          reason: `Razorpay payment verified (${mode})`,
        },
      ],
    });

    const campaign = await Campaign.findById(invoice.campaignId);
    const updatedInvoice = campaign ? await ensureCampaignInvoice(campaign) : invoice;

    await addAuditLog({
      req,
      action: "client_payment.razorpay_verified",
      entityType: "client_payment",
      entityId: payment._id,
      after: {
        invoiceNumber: invoice.invoiceNumber,
        amount: paidAmount,
        razorpayPaymentId: razorpay_payment_id,
        mode,
      },
    });

    await notifyClientUsersSafely(
      {
        clientId: invoice.clientId,
        title: "Payment successful",
        message: `₹${paidAmount.toLocaleString("en-IN")} received for ${invoice.campaignName} (${invoice.invoiceNumber}).`,
        type: "payment",
        link: "/client/billing",
      },
      "Razorpay payment"
    );

    return res.status(201).json({
      success: true,
      message: "Payment verified and invoice updated!",
      payment,
      invoice: updatedInvoice,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/billing/razorpay/webhook
export const handleRazorpayWebhook = async (req, res) => {
  try {
    const signature = req.headers["x-razorpay-signature"];
    const rawBody =
      typeof req.body === "string"
        ? req.body
        : Buffer.isBuffer(req.body)
          ? req.body.toString("utf8")
          : JSON.stringify(req.body || {});

    if (!verifyRazorpayWebhookSignature({ rawBody, signature })) {
      return res.status(400).json({ success: false, message: "Invalid webhook signature" });
    }

    const payload = typeof req.body === "object" && !Buffer.isBuffer(req.body)
      ? req.body
      : JSON.parse(rawBody);

    if (payload.event === "payment.captured") {
      const entity = payload.payload?.payment?.entity;
      const invoiceId = entity?.notes?.invoiceId;
      if (entity && invoiceId) {
        const already = await Payment.findOne({ razorpayPaymentId: entity.id });
        const invoice = await Invoice.findById(invoiceId);
        if (!already && invoice) {
          const amountRupees = Math.round(Number(entity.amount || 0)) / 100;
          await Payment.create({
            clientId: invoice.clientId,
            campaignId: invoice.campaignId,
            invoiceId: invoice._id,
            client: invoice.clientName,
            campaign: invoice.campaignName,
            amount: amountRupees,
            date: new Date(),
            method: "Razorpay",
            status: "Paid",
            transactionReference: entity.id,
            razorpayOrderId: entity.order_id || "",
            razorpayPaymentId: entity.id,
            statusHistory: [{ status: "Paid", transactionReference: entity.id, reason: "Razorpay webhook captured" }],
          });
          const campaign = await Campaign.findById(invoice.campaignId);
          if (campaign) await ensureCampaignInvoice(campaign);
        }
      }
    }

    return res.status(200).json({ status: "ok" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
