
import Payment from "../models/Payment.js";
import Client from "../models/Client.js";
import Campaign from "../models/Campaign.js";
import {
  notifyClientUsersSafely,
} from "../utils/notify.js";
import { addAuditLog } from "../utils/audit.js";
import {
  ensureCampaignInvoice,
  generatePaymentReceiptPdfBuffer,
} from "../utils/invoiceService.js";

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);

// ADD PAYMENT
export const addPayment = async (req, res) => {
  try {
    const {
      clientId,
      campaignId,
      amount,
      date,
      method,
      status,
      transactionReference,
    } = req.body;

    if (!clientId || !campaignId || !amount || !date || !method) {
      return res.status(400).json({
        success: false,
        message: "All required fields are mandatory",
      });
    }

    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      return res.status(400).json({
        success: false,
        message: "Amount must be greater than zero",
      });
    }

    const [clientRecord, campaignRecord] = await Promise.all([
      Client.findById(clientId),
      Campaign.findById(campaignId),
    ]);
    if (!clientRecord || !campaignRecord) {
      return res.status(404).json({
        success: false,
        message: "Client or campaign not found",
      });
    }
    if (!campaignRecord.clientId?.equals(clientRecord._id)) {
      return res.status(400).json({
        success: false,
        message: "The selected campaign does not belong to this client",
      });
    }

    const paymentStatus = status || "Pending";
    if (!["Paid", "Pending"].includes(paymentStatus)) {
      return res.status(400).json({
        success: false,
        message: "Payment status must be Paid or Pending",
      });
    }
    const cleanReference = String(transactionReference || "").trim();
    if (paymentStatus === "Paid" && !cleanReference) {
      return res.status(400).json({
        success: false,
        message: "A transaction reference is required for received payments",
      });
    }

    const payment = await Payment.create({
      clientId: clientRecord._id,
      campaignId: campaignRecord._id,
      client: clientRecord.companyName || clientRecord.name,
      campaign: campaignRecord.campaignName,
      amount: Number(amount),
      date,
      method,
      status: paymentStatus,
      transactionReference: cleanReference,
      statusHistory: [{
        status: paymentStatus,
        changedBy: req.user._id,
        transactionReference: cleanReference,
      }],
    });
    const invoice = await ensureCampaignInvoice(campaignRecord, clientRecord).catch(() => null);
    if (invoice && !payment.invoiceId) {
      payment.invoiceId = invoice._id;
      await payment.save();
    if (payment.campaignId) {
      const campaignRecord = await Campaign.findById(payment.campaignId);
      if (campaignRecord) {
        await ensureCampaignInvoice(campaignRecord).catch(() => null);
      }
    }
    }
    await addAuditLog({
      req,
      action: "client_payment.created",
      entityType: "client_payment",
      entityId: payment._id,
      after: { clientId: payment.clientId, amount: payment.amount, status: payment.status },
    });
    await notifyClientUsersSafely(
      {
        clientId: payment.clientId,
        title: "Campaign payment recorded",
        message: `₹${payment.amount.toLocaleString("en-IN")} payment for ${payment.campaign} is ${payment.status.toLowerCase()}.`,
        type: "payment",
        link: "/client/billing",
      },
      "Client payment"
    );

    res.status(201).json({
      success: true,
      message: "Payment added successfully",
      payment,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET ALL PAYMENTS
export const getPayments = async (req, res) => {
  try {
    const payments = await Payment.find().sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      total: payments.length,
      payments,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// UPDATE PAYMENT
export const updatePayment = async (req, res) => {
  try {
    const payment = await Payment.findById(req.params.id);

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found",
      });
    }

    if (payment.status !== "Pending") {
      return res.status(409).json({
        success: false,
        message: "Only pending payments can be updated",
      });
    }

    if (req.body.status === "Paid") {
      const transactionReference = String(
        req.body.transactionReference || payment.transactionReference || ""
      ).trim();
      if (!transactionReference || transactionReference.length > 120) {
        return res.status(400).json({
          success: false,
          message: "A valid transaction reference is required",
        });
      }
      payment.status = "Paid";
      payment.transactionReference = transactionReference;
      payment.statusHistory.push({
        status: "Paid",
        changedBy: req.user._id,
        transactionReference,
      });
    } else if (req.body.status === "Voided") {
      const reason = String(req.body.reason || "").trim();
      if (!reason || reason.length > 500) {
        return res.status(400).json({
          success: false,
          message: "A void reason of up to 500 characters is required",
        });
      }
      payment.status = "Voided";
      payment.voidReason = reason;
      payment.voidedAt = new Date();
      payment.voidedBy = req.user._id;
      payment.statusHistory.push({
        status: "Voided",
        changedBy: req.user._id,
        reason,
      });
    } else {
      return res.status(400).json({
        success: false,
        message: "Status must be Paid or Voided",
      });
    }

    await payment.save();
    if (payment.campaignId) {
      const campaignRecord = await Campaign.findById(payment.campaignId);
      if (campaignRecord) {
        await ensureCampaignInvoice(campaignRecord).catch(() => null);
      }
    }
    await addAuditLog({
      req,
      action: `client_payment.${payment.status.toLowerCase()}`,
      entityType: "client_payment",
      entityId: payment._id,
      after: {
        status: payment.status,
        transactionReference: payment.transactionReference,
        voidReason: payment.voidReason,
      },
    });
    await notifyClientUsersSafely(
      {
        clientId: payment.clientId,
        title: "Campaign payment updated",
        message: `Payment for ${payment.campaign} is now ${payment.status.toLowerCase()}.`,
        type: "payment",
        link: "/client/billing",
      },
      "Client payment"
    );

    res.status(200).json({
      success: true,
      message: "Payment updated successfully",
      payment,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// DELETE PAYMENT
export const getPaymentInvoice = async (req, res) => {
  try {
    const payment = await Payment.findById(req.params.id);
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found" });
    if (req.user.role === "client") {
      const client = req.user.clientId
        ? await Client.findById(req.user.clientId)
        : await Client.findOne({ email: req.user.email.toLowerCase() });
      let ownsPayment = Boolean(
        client && payment.clientId && payment.clientId.equals(client._id)
      );
      if (client && !payment.clientId) {
        const names = [client.name, client.companyName].filter(Boolean);
        const duplicateClient = await Client.findOne({
          _id: { $ne: client._id },
          $or: [{ name: { $in: names } }, { companyName: { $in: names } }],
        }).select("_id");
        ownsPayment =
          !duplicateClient &&
          names.some(
            (name) =>
              name.toLowerCase() === String(payment.client).toLowerCase()
          );
      }
      if (!ownsPayment) {
        return res.status(403).json({ success: false, message: "Access denied" });
      }
    }

    const amount = `₹${Number(payment.amount || 0).toLocaleString("en-IN")}`;
    const clientName = escapeHtml(payment.client);
    const campaignName = escapeHtml(payment.campaign);
    const method = escapeHtml(payment.method);
    const status = escapeHtml(payment.status);
    const transactionReference = escapeHtml(payment.transactionReference || "-");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Invoice</title>
      <style>body{font-family:Arial;padding:40px;color:#1b2a44}header{display:flex;justify-content:space-between;border-bottom:2px solid #3478df;padding-bottom:20px}.brand{font-size:24px;font-weight:bold;color:#3478df}table{width:100%;border-collapse:collapse;margin-top:30px}th,td{padding:12px;border:1px solid #ddd;text-align:left}th{background:#f4f7fb}.total{text-align:right;font-size:22px;font-weight:bold;margin-top:24px}@media print{button{display:none}}</style>
      </head><body><header><div><div class="brand">eVijay Ads</div><div>Every Ride, A Moving Advertisement.</div></div><div><b>PAYMENT RECEIPT</b><br>Reference: ${payment._id}</div></header>
      <table><tr><th>Client</th><td>${clientName}</td></tr><tr><th>Campaign</th><td>${campaignName}</td></tr><tr><th>Payment Date</th><td>${new Date(payment.date).toLocaleDateString("en-IN")}</td></tr><tr><th>Method</th><td>${method}</td></tr><tr><th>Status</th><td>${status}</td></tr><tr><th>Transaction Reference</th><td>${transactionReference}</td></tr></table>
      <div class="total">Amount: ${amount}</div><button onclick="window.print()" style="margin-top:30px;padding:10px 16px">Print / Save as PDF</button></body></html>`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.send(html);
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getPaymentReceiptPdf = async (req, res) => {
  try {
    const payment = await Payment.findById(req.params.id);
    if (!payment) return res.status(404).json({ success: false, message: "Payment not found" });

    let client = null;
    if (req.user.role === "client") {
      client = req.user.clientId
        ? await Client.findById(req.user.clientId)
        : await Client.findOne({ email: req.user.email.toLowerCase() });
      const ownsPayment = Boolean(client && payment.clientId && payment.clientId.equals(client._id));
      if (!ownsPayment) {
        return res.status(403).json({ success: false, message: "Access denied" });
      }
    } else if (payment.clientId) {
      client = await Client.findById(payment.clientId);
    }

    const pdfBuffer = await generatePaymentReceiptPdfBuffer({ payment, client });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="receipt-${String(payment._id).slice(-8).toUpperCase()}.pdf"`
    );
    return res.send(pdfBuffer);
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const deletePayment = async (req, res) => {
  return res.status(409).json({
    success: false,
    message: "Payments are ledger records and cannot be deleted. Void a pending record with a reason instead.",
  });
};
