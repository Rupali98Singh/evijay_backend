
import AdRequest from "../models/AdRequest.js";
import Partner from "../models/Partner.js";
import Vehicle from "../models/Vehicle.js";
import Assignment from "../models/Assignment.js";
import { addAuditLog } from "../utils/audit.js";
import { createNotificationSafely } from "../utils/notify.js";

// PARTNER: CREATE AD REQUEST
export const createAdRequest = async (req, res) => {
  try {
    const userId = req.user._id;

    // Find logged-in partner
    const partner = await Partner.findOne({ user: userId });

    if (!partner || partner.status !== "Active") {
      return res.status(403).json({
        success: false,
        message: "Your partner account is not active.",
      });
    }

    // Find partner vehicle
    const vehicle = await Vehicle.findOne({
      vehicleNumber: partner.vehicle,
    });

    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: "Vehicle not found.",
      });
    }

    // Check if vehicle already has a current active ad
    const today = new Date();

    const activeAssignment = await Assignment.findOne({
      vehicle: vehicle._id,
      status: "Active",
      startDate: { $lte: today },
      endDate: { $gte: today },
    });

    if (activeAssignment) {
      return res.status(400).json({
        success: false,
        message: "Your vehicle already has an active advertisement.",
      });
    }

    const upcomingAssignment = await Assignment.findOne({
      vehicle: vehicle._id,
      status: "Active",
      startDate: { $gt: today },
      endDate: { $gte: today },
    });

    if (upcomingAssignment) {
      return res.status(400).json({
        success: false,
        message: "An advertisement is already scheduled for your vehicle.",
      });
    }

    const existingRequests = await AdRequest.find({
      partner: partner._id,
      status: { $in: ["Pending", "Approved"] },
    }).sort({ createdAt: -1 });
    const latestAssignment = await Assignment.findOne({
      vehicle: vehicle._id,
    })
      .sort({ createdAt: -1 })
      .select("createdAt");
    const existingRequest = existingRequests.find(
      (request) =>
        !latestAssignment ||
        new Date(latestAssignment.createdAt) < new Date(request.createdAt)
    );

    if (existingRequest) {
      return res.status(409).json({
        success: false,
        message: existingRequest.status === "Pending"
          ? "You already have a pending ad request."
          : "Your request is approved and awaiting an advertisement assignment.",
        request: existingRequest,
      });
    }

    // Create request
    const adRequest = await AdRequest.create({
      user: userId,
      partner: partner._id,
      vehicle: vehicle._id,
      partnerName: partner.name,
      vehicleNumber: vehicle.vehicleNumber,
      city: partner.city || "",
      message:
        req.body.message ||
        "I want an advertisement for my vehicle.",
    });

    return res.status(201).json({
      success: true,
      message: "Ad request submitted successfully.",
      request: adRequest,
    });
  } catch (error) {
    console.error("Create Ad Request Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while creating ad request.",
      error: error.message,
    });
  }
};

// PARTNER: GET OWN AD REQUESTS
export const getMyAdRequests = async (req, res) => {
  try {
    const requests = await AdRequest.find({
      user: req.user._id,
    }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: requests.length,
      requests,
    });
  } catch (error) {
    console.error("Get My Ad Requests Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while fetching your ad requests.",
      error: error.message,
    });
  }
};

// ADMIN: GET ALL AD REQUESTS
export const getAllAdRequests = async (req, res) => {
  try {
    const requests = await AdRequest.find()
      .populate("partner", "name phone email")
      .populate("vehicle", "vehicleNumber vehicleType")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: requests.length,
      requests,
    });
  } catch (error) {
    console.error("Get All Ad Requests Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while fetching ad requests.",
      error: error.message,
    });
  }
};

// ADMIN: APPROVE OR REJECT AD REQUEST
export const updateAdRequestStatus = async (req, res) => {
  try {
    const { status, adminRemarks } = req.body;
    const remarks = String(adminRemarks || "").trim().slice(0, 500);

    if (!["Approved", "Rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be Approved or Rejected.",
      });
    }

    if (status === "Rejected" && !remarks) {
      return res.status(400).json({
        success: false,
        message: "Add a reason before rejecting an ad request.",
      });
    }

    const adRequest = await AdRequest.findById(req.params.id);

    if (!adRequest) {
      return res.status(404).json({
        success: false,
        message: "Ad request not found.",
      });
    }

    if (adRequest.status !== "Pending") {
      return res.status(400).json({
        success: false,
        message: "This request has already been reviewed.",
      });
    }

    const previousStatus = adRequest.status;
    adRequest.status = status;
    adRequest.adminRemarks = remarks;
    adRequest.reviewedBy = req.user._id;
    adRequest.reviewedAt = new Date();

    await adRequest.save();
    await addAuditLog({
      req,
      action: `ad_request.${status.toLowerCase()}`,
      entityType: "AdRequest",
      entityId: adRequest._id,
      before: { status: previousStatus },
      after: { status, adminRemarks: remarks },
      reason: remarks,
    });

    const partner = await Partner.findById(adRequest.partner).select("user");
    if (partner?.user) {
      await createNotificationSafely({
        user: partner.user,
        role: "partner",
        title: status === "Approved" ? "Ad request approved" : "Ad request rejected",
        message: status === "Approved"
          ? "Your request was approved. An admin must still assign a campaign to your vehicle before an ad appears."
          : `Your ad request was rejected. Reason: ${remarks}`,
        type: status === "Approved" ? "assignment" : "info",
        link: "/partner",
      }, "Ad request review");
    }

    return res.status(200).json({
      success: true,
      message: `Ad request ${status.toLowerCase()} successfully.`,
      request: adRequest,
    });
  } catch (error) {
    console.error("Update Ad Request Status Error:", error);

    return res.status(500).json({
      success: false,
      message: "Server error while updating ad request.",
      error: error.message,
    });
  }
};
