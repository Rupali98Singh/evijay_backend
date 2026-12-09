
import Earning from "../models/Earning.js";
import Partner from "../models/Partner.js";
import Assignment from "../models/Assignment.js";
import { addAuditLog } from "../utils/audit.js";
import { createNotificationSafely } from "../utils/notify.js";
import mongoose from "mongoose";
import crypto from "crypto";
import PayoutBatch from "../models/PayoutBatch.js";
import { accrueAssignment, runAutoAccrual } from "../utils/accrual.js";

// ADD EARNING - ADMIN
export const addEarning = async (req, res) => {
  try {
    const { partner, vehicle, campaign, activeDays, dailyRate } = req.body;

    if (!partner || !vehicle || !campaign || !activeDays || !dailyRate) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    if (Number(activeDays) <= 0 || Number(dailyRate) <= 0) {
      return res.status(400).json({
        success: false,
        message: "Active days and daily rate must be greater than zero",
      });
    }

    const amount = Number(activeDays) * Number(dailyRate);

    const partnerRecord = await Partner.findOne({ name: partner, vehicle });
    if (!partnerRecord) {
      return res.status(400).json({
        success: false,
        message: "Selected partner and vehicle do not match",
      });
    }

    const earning = await Earning.create({
      partnerId: partnerRecord._id,
      partner,
      vehicle,
      campaign,
      activeDays: Number(activeDays),
      dailyRate: Number(dailyRate),
      amount,
      status: "Pending",
    });
    await addAuditLog({
      req,
      action: "earning.created",
      entityType: "earning",
      entityId: earning._id,
      after: { partnerId: partnerRecord._id, amount, status: earning.status },
    });

    return res.status(201).json({
      success: true,
      message: "Earning added successfully",
      earning,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET ALL EARNINGS - ADMIN
export const getEarnings = async (req, res) => {
  try {
    const earnings = await Earning.find().sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      total: earnings.length,
      earnings,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET MY EARNINGS - PARTNER
export const getMyEarnings = async (req, res) => {
  try {
    const partner = await Partner.findOne({
      user: req.user._id,
    });

    if (!partner) {
      return res.status(404).json({
        success: false,
        message: "Partner profile not found",
      });
    }

    // Fetch only this partner's records
    const earnings = await Earning.find({
      $or: [
        { partnerId: partner._id },
        {
          partnerId: null,
          partner: partner.name,
          vehicle: partner.vehicle,
        },
      ],
    }).sort({ createdAt: -1 });
    const payableEarnings = earnings.filter(
      (item) => item.status !== "Voided"
    );

    const now = new Date();

    const monthStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      1
    );

    const nextMonth = new Date(
      now.getFullYear(),
      now.getMonth() + 1,
      1
    );

    const monthlyEarnings = payableEarnings
      .filter(
        (item) =>
          item.createdAt >= monthStart &&
          item.createdAt < nextMonth
      )
      .reduce((total, item) => total + Number(item.amount || 0), 0);

    const lifetimeEarnings = payableEarnings.reduce(
      (total, item) => total + Number(item.amount || 0),
      0
    );

    const pendingAmount = payableEarnings
      .filter((item) => item.status === "Pending")
      .reduce((total, item) => total + Number(item.amount || 0), 0);

    const paidAmount = payableEarnings
      .filter((item) => item.status === "Paid")
      .reduce((total, item) => total + Number(item.amount || 0), 0);

    const totalActiveDays = payableEarnings.reduce(
      (total, item) => total + Number(item.activeDays || 0),
      0
    );

    const payoutBatches = await PayoutBatch.find({ partnerId: partner._id })
      .sort({ paidAt: -1, createdAt: -1 })
      .limit(50)
      .lean();

    return res.status(200).json({
      success: true,
      summary: {
        monthlyEarnings,
        lifetimeEarnings,
        pendingAmount,
        paidAmount,
        totalActiveDays,
      },
      total: earnings.length,
      earnings,
      payoutBatches,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// UPDATE PAYMENT STATUS - ADMIN
export const updateEarning = async (req, res) => {
  try {
    const earning = await Earning.findById(req.params.id);

    if (!earning) {
      return res.status(404).json({
        success: false,
        message: "Earning not found",
      });
    }

    if (earning.status !== "Pending") {
      return res.status(409).json({
        success: false,
        message: "Only pending earnings can be changed",
      });
    }

    if (req.body.status === "Paid") {
      const paidAt = new Date(req.body.paidAt);
      const paymentMethod = String(req.body.paymentMethod || "").trim();
      const transactionReference = String(
        req.body.transactionReference || ""
      ).trim();
      const paymentMethods = ["Bank Transfer", "UPI", "Cash", "Other"];
      if (
        Number.isNaN(paidAt.getTime()) ||
        paidAt > new Date() ||
        !paymentMethods.includes(paymentMethod) ||
        !transactionReference ||
        transactionReference.length > 120
      ) {
        return res.status(400).json({
          success: false,
          message: "Provide a valid payout date, method and transaction reference",
        });
      }
      earning.status = "Paid";
      earning.paidAt = paidAt;
      earning.paymentMethod = paymentMethod;
      earning.transactionReference = transactionReference;
      earning.payoutHistory.push({
        event: "paid",
        amount: earning.amount,
        paidAt,
        method: paymentMethod,
        transactionReference,
        recordedBy: req.user._id,
      });
    } else if (req.body.status === "Voided") {
      const reason = String(req.body.reason || "").trim();
      if (!reason || reason.length > 500) {
        return res.status(400).json({
          success: false,
          message: "A void reason of up to 500 characters is required",
        });
      }
      earning.status = "Voided";
      earning.voidReason = reason;
      earning.voidedAt = new Date();
      earning.voidedBy = req.user._id;
      earning.payoutHistory.push({
        event: "voided",
        amount: earning.amount,
        reason,
        recordedBy: req.user._id,
      });
    } else {
      return res.status(400).json({
        success: false,
        message: "Status must be Paid or Voided",
      });
    }

    await earning.save();
    await addAuditLog({
      req,
      action: `earning.${earning.status.toLowerCase()}`,
      entityType: "earning",
      entityId: earning._id,
      after: {
        status: earning.status,
        amount: earning.amount,
        paymentMethod: earning.paymentMethod,
        transactionReference: earning.transactionReference,
        voidReason: earning.voidReason,
      },
    });
    if (earning.status === "Paid") {
      const partner = await Partner.findById(earning.partnerId).select("user");
      if (partner?.user) {
        await createNotificationSafely(
          {
            user: partner.user,
            role: "partner",
            title: "Partner payout recorded",
            message: `₹${Number(earning.amount).toLocaleString("en-IN")} payout was recorded.`,
            type: "payment",
            link: "/partner",
          },
          "Partner payout"
        );
      }
    }

    return res.status(200).json({
      success: true,
      message: "Earning updated successfully",
      earning,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ACCRUE EARNING FOR ONE ASSIGNMENT - ADMIN
export const accrueAssignmentEarning = async (req, res) => {
  try {
    const assignment = await Assignment.findById(req.params.assignmentId);
    if (!assignment) {
      return res.status(404).json({ success: false, message: "Assignment not found" });
    }

    const result = await accrueAssignment(assignment, { req });
    if (result.missingPartner) {
      return res.status(404).json({ success: false, message: "Partner not found for this assignment" });
    }

    return res.status(200).json({
      success: true,
      message: "Assignment earning calculated",
      action: result.action,
      earning: result.earning,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// ACCRUE ALL ASSIGNMENTS NOW - ADMIN
export const accrueAllEarnings = async (req, res) => {
  try {
    const result = await runAutoAccrual();
    return res.status(200).json({ success: true, message: "Earnings updated", ...result });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// SETTLE ALL PENDING EARNINGS OF A PARTNER IN ONE PAYOUT BATCH - ADMIN
export const createPayoutBatch = async (req, res) => {
  try {
    const { partnerId, method, transactionReference } = req.body;
    const paidAt = new Date(req.body.paidAt);
    const reference = String(transactionReference || "").trim();
    if (
      !mongoose.isValidObjectId(partnerId) ||
      Number.isNaN(paidAt.getTime()) ||
      paidAt > new Date() ||
      !["Bank Transfer", "UPI", "Cash", "Other"].includes(method) ||
      !reference ||
      reference.length > 120
    ) {
      return res.status(400).json({
        success: false,
        message: "Provide partner, valid payout date, method and transaction reference",
      });
    }

    const partner = await Partner.findById(partnerId);
    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner not found" });
    }

    const pending = await Earning.find({
      status: "Pending",
      amount: { $gt: 0 },
      $or: [{ partnerId: partner._id }, { partnerId: null, partner: partner.name, vehicle: partner.vehicle }],
    });
    if (!pending.length) {
      return res.status(409).json({ success: false, message: "This partner has no pending earnings" });
    }

    const ids = pending.map((row) => row._id);
    // The status guard makes a double click harmless: a row can only be paid once.
    await Earning.updateMany(
      { _id: { $in: ids }, status: "Pending" },
      {
        $set: { status: "Paid", paidAt, paymentMethod: method, transactionReference: reference },
      }
    );
    const settled = await Earning.find({
      _id: { $in: ids },
      status: "Paid",
      transactionReference: reference,
    });
    for (const row of settled) {
      row.payoutHistory.push({
        event: "paid",
        amount: row.amount,
        paidAt,
        method,
        transactionReference: reference,
        recordedBy: req.user._id,
      });
      await row.save();
    }
    const totalAmount = settled.reduce((total, row) => total + Number(row.amount || 0), 0);

    const batch = await PayoutBatch.create({
      batchNo: `PB-${paidAt.toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      partnerId: partner._id,
      partnerName: partner.name,
      earnings: settled.map((row) => row._id),
      totalAmount,
      method,
      transactionReference: reference,
      paidAt,
      createdBy: req.user._id,
    });
    await addAuditLog({
      req,
      action: "payout_batch.created",
      entityType: "payout_batch",
      entityId: batch._id,
      after: { batchNo: batch.batchNo, partnerId: partner._id, totalAmount, rows: settled.length },
    });
    if (partner.user) {
      await createNotificationSafely(
        {
          user: partner.user,
          role: "partner",
          title: "Partner payout recorded",
          message: `₹${totalAmount.toLocaleString("en-IN")} was paid to you (ref ${reference}).`,
          type: "payment",
          link: "/partner",
        },
        "Partner payout batch"
      );
    }

    return res.status(201).json({ success: true, message: "Payout batch recorded", batch });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// LIST PAYOUT BATCHES - ADMIN
export const getPayoutBatches = async (req, res) => {
  try {
    const batches = await PayoutBatch.find().sort({ createdAt: -1 }).limit(200);
    return res.status(200).json({ success: true, total: batches.length, batches });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// MARK A PAYOUT BATCH AS RECONCILED WITH THE BANK STATEMENT - ADMIN
export const reconcilePayoutBatch = async (req, res) => {
  try {
    const batch = await PayoutBatch.findById(req.params.id);
    if (!batch) return res.status(404).json({ success: false, message: "Payout batch not found" });
    batch.reconciled = true;
    batch.reconciledAt = new Date();
    await batch.save();
    await addAuditLog({ req, action: "payout_batch.reconciled", entityType: "payout_batch", entityId: batch._id });
    return res.status(200).json({ success: true, batch });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteEarning = async (req, res) => {
  return res.status(409).json({
    success: false,
    message: "Earnings are ledger records and cannot be deleted. Record a void with a reason instead.",
  });
};
