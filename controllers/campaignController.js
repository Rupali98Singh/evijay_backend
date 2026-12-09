
import Campaign from "../models/Campaign.js";
import Client from "../models/Client.js";
import { addAuditLog } from "../utils/audit.js";
import Assignment from "../models/Assignment.js";
import Payment from "../models/Payment.js";
import CampaignRequest from "../models/CampaignRequest.js";
import { ensureCampaignInvoice } from "../utils/invoiceService.js";
import { notifyClientUsersSafely } from "../utils/notify.js";

const validateOptionalUrl = (value) => {
  const clean = String(value || "").trim();
  if (!clean) return { valid: true, value: "" };
  try {
    const parsed = new URL(clean);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return { valid: false, error: "Destination URL must start with http:// or https://" };
    }
    return { valid: true, value: parsed.toString() };
  } catch {
    return { valid: false, error: "Enter a valid destination URL (e.g. https://example.com)" };
  }
};

const MONEY_FIELDS = {
  partnerSharePercent: { max: 100, label: "Partner share %" },
  printInstallCostPerVehicle: { max: Infinity, label: "Print/installation cost" },
  overheadPerVehicleDay: { max: Infinity, label: "Overhead per vehicle per day" },
};

// Returns { values } with only the provided fields, or { error } for a bad number.
const readProfitFields = (body) => {
  const values = {};
  for (const [field, rule] of Object.entries(MONEY_FIELDS)) {
    if (body[field] === undefined || body[field] === "") continue;
    const value = Number(body[field]);
    if (!Number.isFinite(value) || value < 0 || value > rule.max) {
      return { error: `${rule.label} is invalid` };
    }
    values[field] = value;
  }
  return { values };
};

const normalizeTargetAreas = (value) => {
  const areas = Array.isArray(value) ? value : String(value || "").split(",");
  return areas.map((area) => String(area).trim()).filter(Boolean);
};

// ADD CAMPAIGN
export const addCampaign = async (req, res) => {
  try {
    const {
      campaignName,
      client,
      clientName,
      description,
      budget,
      taxRate,
      vehicleCapacity,
      startDate,
      endDate,
      city,
      targetAreas,
      billingModel,
      printDetails,
      destinationUrl,
      promoCode,
      offerTitle,
      scanLandingMode,
      estimatedOrderValue,
      manualConversions,
    } = req.body;

    const clientReference = String(client || "").trim();
    const clientId = /^[a-f\d]{24}$/i.test(clientReference)
      ? clientReference
      : "";
    const requestedClientName = String(
      clientName || (!clientId ? clientReference : "")
    ).trim();
    const missingFields = [
      !String(campaignName || "").trim() && "Campaign Name",
      !clientId && !requestedClientName && "Client",
      (budget === undefined || budget === null || budget === "") && "Budget",
      !startDate && "Start Date",
      !endDate && "End Date",
    ].filter(Boolean);

    if (missingFields.length) {
      return res.status(400).json({
        success: false,
        message: `Required fields are missing: ${missingFields.join(", ")}`,
      });
    }

    let clientRecord;
    if (clientId) {
      clientRecord = await Client.findById(clientId);
    } else {
      const escapedName = requestedClientName.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );
      const matches = await Client.find({
        $or: [
          { name: { $regex: `^${escapedName}$`, $options: "i" } },
          { companyName: { $regex: `^${escapedName}$`, $options: "i" } },
        ],
      });
      if (matches.length > 1) {
        return res.status(409).json({
          success: false,
          message: "More than one client has this name. Select the client from the list.",
        });
      }
      clientRecord = matches[0];
    }

    if (!clientRecord) {
      return res.status(404).json({
        success: false,
        message: "Client not found. Select a registered client.",
      });
    }

    const capacity =
      vehicleCapacity === undefined ||
      vehicleCapacity === null ||
      vehicleCapacity === ""
        ? null
        : Number(vehicleCapacity);
    const taxPercent = taxRate === undefined || taxRate === "" ? 0 : Number(taxRate);
    if (
      !Number.isFinite(Number(budget)) ||
      Number(budget) < 0 ||
      !Number.isFinite(taxPercent) ||
      taxPercent < 0 ||
      taxPercent > 100 ||
      Number.isNaN(new Date(startDate).getTime()) ||
      Number.isNaN(new Date(endDate).getTime()) ||
      new Date(endDate) < new Date(startDate) ||
      (capacity !== null && (!Number.isInteger(capacity) || capacity < 0))
    ) {
      return res.status(400).json({
        success: false,
        message: "Please check budget, vehicle capacity and campaign dates",
      });
    }

    const profitFields = readProfitFields(req.body);
    if (profitFields.error) {
      return res.status(400).json({ success: false, message: profitFields.error });
    }
    const urlCheck = validateOptionalUrl(destinationUrl);
    if (!urlCheck.valid) {
      return res.status(400).json({ success: false, message: urlCheck.error });
    }

    const campaign = await Campaign.create({
      ...profitFields.values,
      campaignName,
      clientName: clientRecord.companyName || clientRecord.name,
      clientId: clientRecord._id,
      description,
      budget,
      taxRate: taxPercent,
      vehicleCapacity: capacity,
      startDate,
      endDate,
      city,
      targetAreas: normalizeTargetAreas(targetAreas),
      billingModel,
      printDetails,
      destinationUrl: urlCheck.value,
      promoCode: String(promoCode || "").trim().toUpperCase(),
      offerTitle: String(offerTitle || "").trim(),
      scanLandingMode: scanLandingMode === "direct" ? "direct" : "landing",
      estimatedOrderValue:
        estimatedOrderValue !== undefined && estimatedOrderValue !== ""
          ? Math.max(0, Number(estimatedOrderValue) || 0)
          : 500,
      manualConversions:
        manualConversions !== undefined && manualConversions !== ""
          ? Math.max(0, Math.floor(Number(manualConversions) || 0))
          : 0,
    });
    await ensureCampaignInvoice(campaign, clientRecord).catch((err) =>
      console.error("Auto invoice generation error:", err.message)
    );
    await addAuditLog({
      req,
      action: "campaign.created",
      entityType: "campaign",
      entityId: campaign._id,
      after: { campaignName: campaign.campaignName, clientId: campaign.clientId },
    });

    res.status(201).json({
      success: true,
      message: "Campaign added successfully",
      campaign,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET ALL CAMPAIGNS
export const getCampaigns = async (req, res) => {
  try {
    const campaigns = await Campaign.find()
      .populate("creativeFiles", "originalName storedName mimeType")
      .sort({ createdAt: -1 });
    const assignmentCounts = await Assignment.aggregate([
      { $match: { campaign: { $in: campaigns.map((item) => item._id) } } },
      {
        $group: {
          _id: "$campaign",
          historicalVehicles: { $addToSet: "$vehicle" },
          occupiedVehicles: {
            $addToSet: {
              $cond: [
                { $in: ["$status", ["Active", "Paused"]] },
                "$vehicle",
                null,
              ],
            },
          },
          running: {
            $sum: { $cond: [{ $eq: ["$status", "Active"] }, 1, 0] },
          },
          stopped: {
            $sum: { $cond: [{ $eq: ["$status", "Stopped"] }, 1, 0] },
          },
          paused: {
            $sum: { $cond: [{ $eq: ["$status", "Paused"] }, 1, 0] },
          },
        },
      },
    ]);
    const countsByCampaign = new Map(
      assignmentCounts.map((item) => [String(item._id), item])
    );
    const campaignsWithInventory = campaigns.map((campaign) => {
      const count = countsByCampaign.get(String(campaign._id));
      const assignedVehicles = count?.historicalVehicles.length || 0;
      const currentlyAssignedVehicles =
        count?.occupiedVehicles.filter(Boolean).length || 0;
      return {
        ...campaign.toObject(),
        assignedVehicles,
        currentlyAssignedVehicles,
        runningAssignments: count?.running || 0,
        stoppedAssignments: count?.stopped || 0,
        pausedAssignments: count?.paused || 0,
        remainingInventory:
          campaign.vehicleCapacity === null
            ? null
            : Math.max(0, campaign.vehicleCapacity - currentlyAssignedVehicles),
      };
    });

    res.status(200).json({
      success: true,
      total: campaignsWithInventory.length,
      campaigns: campaignsWithInventory,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// UPDATE CAMPAIGN
export const updateCampaign = async (req, res) => {
  try {
    const campaign = await Campaign.findById(req.params.id);

    if (!campaign) {
      return res.status(404).json({
        success: false,
        message: "Campaign not found",
      });
    }

    const before = {
      campaignName: campaign.campaignName,
      status: campaign.status,
      budget: campaign.budget,
      taxRate: campaign.taxRate,
    };
    const allowedFields = [
      "campaignName",
      "description",
      "budget",
      "taxRate",
      "startDate",
      "endDate",
      "status",
      "city",
      "targetAreas",
      "billingModel",
      "printDetails",
      "promoCode",
      "offerTitle",
      "scanLandingMode",
    ];

    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        campaign[field] = req.body[field];
      }
    });
    if (req.body.destinationUrl !== undefined) {
      const urlCheck = validateOptionalUrl(req.body.destinationUrl);
      if (!urlCheck.valid) {
        return res.status(400).json({ success: false, message: urlCheck.error });
      }
      campaign.destinationUrl = urlCheck.value;
    }
    if (req.body.estimatedOrderValue !== undefined && req.body.estimatedOrderValue !== "") {
      const val = Number(req.body.estimatedOrderValue);
      if (!Number.isFinite(val) || val < 0) {
        return res.status(400).json({ success: false, message: "Estimated order value must be non-negative" });
      }
      campaign.estimatedOrderValue = val;
    }
    if (req.body.manualConversions !== undefined && req.body.manualConversions !== "") {
      const val = Number(req.body.manualConversions);
      if (!Number.isFinite(val) || val < 0) {
        return res.status(400).json({ success: false, message: "Manual conversions must be non-negative" });
      }
      campaign.manualConversions = Math.floor(val);
    }
    const profitFields = readProfitFields(req.body);
    if (profitFields.error) {
      return res.status(400).json({ success: false, message: profitFields.error });
    }
    Object.assign(campaign, profitFields.values);
    if (req.body.targetAreas !== undefined) {
      campaign.targetAreas = normalizeTargetAreas(req.body.targetAreas);
    }
    if (req.body.taxRate !== undefined) {
      const taxPercent = req.body.taxRate === "" ? 0 : Number(req.body.taxRate);
      if (!Number.isFinite(taxPercent) || taxPercent < 0 || taxPercent > 100) {
        return res.status(400).json({
          success: false,
          message: "Tax rate must be between 0 and 100 percent",
        });
      }
      campaign.taxRate = taxPercent;
    }
    if (req.body.vehicleCapacity !== undefined) {
      const capacity =
        req.body.vehicleCapacity === "" || req.body.vehicleCapacity === null
          ? null
          : Number(req.body.vehicleCapacity);
      if (capacity !== null && (!Number.isInteger(capacity) || capacity < 0)) {
        return res.status(400).json({
          success: false,
          message: "Vehicle capacity must be a non-negative whole number",
        });
      }
      if (capacity !== null) {
        const assignedVehicles = await Assignment.distinct("vehicle", {
          campaign: campaign._id,
          status: { $in: ["Active", "Paused"] },
        });
        const assignedCount = assignedVehicles.length;
        if (capacity < assignedCount) {
          return res.status(409).json({
            success: false,
            message: `Capacity cannot be lower than the ${assignedCount} assigned vehicles`,
          });
        }
      }
      campaign.vehicleCapacity = capacity;
    }

    if (req.body.client !== undefined) {
      const clientRecord = await Client.findById(req.body.client);
      if (!clientRecord) {
        return res.status(404).json({
          success: false,
          message: "Client not found",
        });
      }
      campaign.clientId = clientRecord._id;
      campaign.clientName = clientRecord.companyName || clientRecord.name;
    }

    const updatedStart = new Date(campaign.startDate);
    const updatedEnd = new Date(campaign.endDate);
    if (
      !Number.isFinite(Number(campaign.budget)) ||
      Number(campaign.budget) < 0 ||
      !Number.isFinite(Number(campaign.taxRate)) ||
      Number(campaign.taxRate) < 0 ||
      Number(campaign.taxRate) > 100 ||
      Number.isNaN(updatedStart.getTime()) ||
      Number.isNaN(updatedEnd.getTime()) ||
      updatedEnd < updatedStart
    ) {
      return res.status(400).json({
        success: false,
        message: "Please check campaign budget and dates",
      });
    }
    await campaign.save();
    await ensureCampaignInvoice(campaign).catch((err) =>
      console.error("Auto invoice sync error:", err.message)
    );
    await addAuditLog({
      req,
      action: "campaign.updated",
      entityType: "campaign",
      entityId: campaign._id,
      before,
      after: {
        campaignName: campaign.campaignName,
        status: campaign.status,
        budget: campaign.budget,
        taxRate: campaign.taxRate,
      },
    });

    res.status(200).json({
      success: true,
      message: "Campaign updated successfully",
      campaign,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// DELETE CAMPAIGN
export const deleteCampaign = async (req, res) => {
  try {
    const campaign = await Campaign.findById(req.params.id);

    if (!campaign) {
      return res.status(404).json({
        success: false,
        message: "Campaign not found",
      });
    }

    const [assignmentCount, paymentCount] = await Promise.all([
      Assignment.countDocuments({ campaign: campaign._id }),
      Payment.countDocuments({ campaignId: campaign._id }),
    ]);
    if (assignmentCount || paymentCount) {
      return res.status(409).json({
        success: false,
        message: "Campaigns with assignment or payment history cannot be deleted. Change the campaign status instead.",
      });
    }

    await campaign.deleteOne();
    await addAuditLog({
      req,
      action: "campaign.deleted",
      entityType: "campaign",
      entityId: campaign._id,
      before: { campaignName: campaign.campaignName, clientId: campaign.clientId },
    });
    res.status(200).json({
      success: true,
      message: "Campaign deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET CLIENT CAMPAIGN BOOKING REQUESTS - ADMIN
export const getCampaignRequests = async (req, res) => {
  try {
    const requests = await CampaignRequest.find().sort({ createdAt: -1 }).lean();
    return res.status(200).json({ success: true, requests });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// APPROVE OR REJECT CLIENT CAMPAIGN BOOKING REQUEST - ADMIN
export const reviewCampaignRequest = async (req, res) => {
  try {
    const { status, adminRemarks = "", taxRate = 18 } = req.body || {};
    if (!["Approved", "Rejected"].includes(status)) {
      return res.status(400).json({ success: false, message: "Status must be Approved or Rejected" });
    }
    const request = await CampaignRequest.findById(req.params.id);
    if (!request) {
      return res.status(404).json({ success: false, message: "Campaign request not found" });
    }
    if (request.status !== "Pending") {
      return res.status(409).json({ success: false, message: "Request already reviewed" });
    }

    const remarks = String(adminRemarks || "").trim().slice(0, 500);
    if (status === "Rejected" && !remarks) {
      return res.status(400).json({ success: false, message: "Rejection reason is required" });
    }

    request.status = status;
    request.adminRemarks = remarks;
    request.reviewedBy = req.user._id;
    request.reviewedAt = new Date();

    let createdCampaign = null;
    if (status === "Approved") {
      const client = await Client.findById(request.clientId);
      const urlCheck = validateOptionalUrl(request.destinationUrl);
      createdCampaign = await Campaign.create({
        clientId: request.clientId,
        clientName: client?.companyName || client?.name || request.clientName,
        campaignName: request.campaignName,
        description: request.description,
        city: request.city,
        targetAreas: request.targetAreas || [],
        billingModel: request.billingModel || "Per Vehicle Per Day",
        budget: request.proposedBudget,
        taxRate: Math.min(100, Math.max(0, Number(taxRate) || 0)),
        vehicleCapacity: request.vehiclesNeeded,
        startDate: request.startDate,
        endDate: request.endDate,
        destinationUrl: urlCheck.valid ? urlCheck.value : "",
        promoCode: request.promoCode || "",
        offerTitle: request.offerTitle || "",
        status: "Active",
      });
      request.convertedCampaignId = createdCampaign._id;
      await ensureCampaignInvoice(createdCampaign, client).catch(() => null);
    }

    await request.save();
    await addAuditLog({
      req,
      action: `campaign_request.${status.toLowerCase()}`,
      entityType: "campaign_request",
      entityId: request._id,
      after: { status, convertedCampaignId: createdCampaign?._id || null },
      reason: remarks,
    });

    await notifyClientUsersSafely(
      {
        clientId: request.clientId,
        title: `Campaign request ${status.toLowerCase()}`,
        message:
          status === "Approved"
            ? `"${request.campaignName}" was approved and is now Active!`
            : `"${request.campaignName}" was rejected: ${remarks}`,
        type: status === "Approved" ? "success" : "warning",
        link: "/client/campaigns",
      },
      "Campaign request review"
    );

    return res.status(200).json({
      success: true,
      message: `Campaign request ${status.toLowerCase()}`,
      request,
      campaign: createdCampaign,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
