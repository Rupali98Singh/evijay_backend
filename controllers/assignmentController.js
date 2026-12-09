
import mongoose from "mongoose";
import Assignment from "../models/Assignment.js";
import Campaign from "../models/Campaign.js";
import Vehicle from "../models/Vehicle.js";
import Partner from "../models/Partner.js";
import { addAuditLog } from "../utils/audit.js";
import Earning from "../models/Earning.js";
import FileRecord from "../models/FileRecord.js";
import {
  createNotificationSafely,
  notifyClientUsersSafely,
} from "../utils/notify.js";
import {
  getAssignmentActiveDays,
  getAssignmentEndOfDay,
} from "../utils/assignmentActivity.js";

const allowedStatuses = [
  "Active",
  "Pending",
  "Paused",
  "Stopped",
  "Completed",
];

// FIND LOGGED-IN PARTNER'S VEHICLE
const getPartnerVehicle = async (userId) => {
  const partner = await Partner.findOne({ user: userId });

  if (!partner || partner.status !== "Active") {
    return null;
  }

  const vehicle = await Vehicle.findOne({
    vehicleNumber: partner.vehicle,
  });

  return vehicle;
};

// ADD ASSIGNMENT
export const addAssignment = async (req, res) => {
  try {
    const {
      campaign,
      vehicle,
      startDate,
      endDate,
      partnerDailyRate,
      creativeFile,
    } = req.body;
    const start = new Date(startDate);
    const end = getAssignmentEndOfDay(endDate);
    const dailyRate = Number(partnerDailyRate);

    if (
      !campaign ||
      !vehicle ||
      !startDate ||
      !endDate ||
      partnerDailyRate === undefined ||
      partnerDailyRate === null ||
      String(partnerDailyRate).trim() === ""
    ) {
      return res.status(400).json({
        success: false,
        message: "All required fields are mandatory",
      });
    }

    if (
      Number.isNaN(start.getTime()) ||
      !end ||
      !Number.isFinite(dailyRate) ||
      dailyRate < 0
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Please provide valid dates and a non-negative partner daily rate",
      });
    }

    if (end < start) {
      return res.status(400).json({
        success: false,
        message: "End date must be after start date",
      });
    }

    const campaignData = await Campaign.findById(campaign);
    const vehicleData = await Vehicle.findById(vehicle);

    if (!campaignData || !vehicleData) {
      return res.status(404).json({
        success: false,
        message: "Campaign or Vehicle not found",
      });
    }

    if (campaignData.status !== "Active") {
      return res.status(400).json({
        success: false,
        message: "Only Active campaigns can be assigned",
      });
    }
    const campaignCreativeIds = (campaignData.creativeFiles || []).map(
      (fileId) => String(fileId)
    );
    if (
      (campaignCreativeIds.length && !creativeFile) ||
      (creativeFile && !campaignCreativeIds.includes(String(creativeFile)))
    ) {
      return res.status(400).json({
        success: false,
        message: "Select a creative that belongs to this campaign",
      });
    }

    if (vehicleData.status !== "Active") {
      return res.status(400).json({
        success: false,
        message: "Only Active vehicles can be assigned",
      });
    }

    if (campaignData.vehicleCapacity !== null) {
      const assignedVehicles = await Assignment.distinct("vehicle", {
        campaign: campaignData._id,
        status: { $in: ["Active", "Paused"] },
      });
      if (
        !assignedVehicles.some(
          (assignedVehicle) => String(assignedVehicle) === String(vehicleData._id)
        ) &&
        assignedVehicles.length >= campaignData.vehicleCapacity
      ) {
        return res.status(409).json({
          success: false,
          message: "Campaign vehicle capacity has been reached",
        });
      }
    }

    const conflict = await Assignment.findOne({
      vehicle,
      status: "Active",
      startDate: { $lte: end },
      endDate: { $gte: start },
    });

    if (conflict) {
      return res.status(400).json({
        success: false,
        message:
          "This vehicle already has an active assignment during these dates",
      });
    }

    const assignment = await Assignment.create({
      campaign,
      campaignName: campaignData.campaignName,
      vehicle,
      vehicleNumber: vehicleData.vehicleNumber,
      partnerName: vehicleData.partnerName,
      startDate,
      endDate,
      partnerDailyRate: dailyRate,
      creativeFile: creativeFile || null,
      status: "Active",
      statusHistory: [
        {
          status: "Active",
          reason: "Assignment created",
          changedAt: new Date(),
        },
      ],
    });
    await addAuditLog({
      req,
      action: "assignment.created",
      entityType: "VehicleAdAssignment",
      entityId: assignment._id,
      after: {
        campaign: assignment.campaign,
        vehicle: assignment.vehicle,
        status: assignment.status,
      },
    });

    const partner = await Partner.findOne({ vehicle: vehicleData.vehicleNumber });
    if (partner?.user) {
      await createNotificationSafely({
        user: partner.user,
        role: "partner",
        title: "New advertisement assigned",
        message: `${campaignData.campaignName} is assigned to ${vehicleData.vehicleNumber}.`,
        type: "assignment",
        link: "/partner",
      }, "Assignment");
    }
    await notifyClientUsersSafely(
      {
        clientId: campaignData.clientId,
        title: "Campaign vehicle assigned",
        message: `${vehicleData.vehicleNumber} was assigned to ${campaignData.campaignName}.`,
        type: "assignment",
        link: "/client/vehicles",
      },
      "Assignment"
    );

    res.status(201).json({
      success: true,
      message: "Assignment created successfully",
      assignment,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const addBulkAssignments = async (req, res) => {
  const { campaign, vehicles, startDate, endDate, partnerDailyRate, creativeFile } =
    req.body;
  const vehicleIds = Array.isArray(vehicles) ? vehicles : [];
  const start = new Date(startDate);
  const end = getAssignmentEndOfDay(endDate);
  const dailyRate = Number(partnerDailyRate);

  if (
    !mongoose.isValidObjectId(campaign) ||
    vehicleIds.length === 0 ||
    vehicleIds.length > 100 ||
    vehicleIds.some((id) => !mongoose.isValidObjectId(id)) ||
    new Set(vehicleIds.map(String)).size !== vehicleIds.length ||
    !startDate ||
    !endDate ||
    partnerDailyRate === undefined ||
    partnerDailyRate === null ||
    String(partnerDailyRate).trim() === ""
  ) {
    return res.status(400).json({
      success: false,
      message: "Provide a campaign, 1-100 unique vehicles, dates and daily rate",
    });
  }
  if (
    Number.isNaN(start.getTime()) ||
    !end ||
    end < start ||
    !Number.isFinite(dailyRate) ||
    dailyRate < 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Please provide valid dates and a non-negative daily rate",
    });
  }

  let session;
  try {
    const [campaignData, vehicleRecords] = await Promise.all([
      Campaign.findById(campaign),
      Vehicle.find({ _id: { $in: vehicleIds } }),
    ]);
    if (!campaignData || vehicleRecords.length !== vehicleIds.length) {
      return res.status(404).json({
        success: false,
        message: "Campaign or one or more vehicles were not found",
      });
    }
    if (campaignData.status !== "Active") {
      return res.status(400).json({
        success: false,
        message: "Only Active campaigns can be assigned",
      });
    }
    const creativeIds = (campaignData.creativeFiles || []).map(String);
    if (
      (creativeIds.length && !creativeFile) ||
      (creativeFile && !creativeIds.includes(String(creativeFile)))
    ) {
      return res.status(400).json({
        success: false,
        message: "Select a creative that belongs to this campaign",
      });
    }
    if (vehicleRecords.some((vehicle) => vehicle.status !== "Active")) {
      return res.status(400).json({
        success: false,
        message: "All selected vehicles must be Active",
      });
    }

    const assignments = vehicleRecords.map((vehicle) => ({
      campaign: campaignData._id,
      campaignName: campaignData.campaignName,
      vehicle: vehicle._id,
      vehicleNumber: vehicle.vehicleNumber,
      partnerName: vehicle.partnerName,
      startDate,
      endDate: end,
      partnerDailyRate: dailyRate,
      creativeFile: creativeFile || null,
      status: "Active",
      statusHistory: [
        {
          status: "Active",
          reason: "Assignment created",
          changedAt: new Date(),
        },
      ],
    }));

    session = await mongoose.startSession();
    let createdAssignments = [];
    await session.withTransaction(async () => {
      const campaignLock = await Campaign.updateOne(
        { _id: campaignData._id, status: "Active" },
        { $inc: { assignmentLockVersion: 1 } },
        { session }
      );
      if (campaignLock.matchedCount !== 1) {
        const error = new Error("Campaign is no longer Active");
        error.status = 409;
        throw error;
      }
      for (const vehicleId of vehicleIds) {
        const lock = await Vehicle.updateOne(
          { _id: vehicleId, status: "Active" },
          { $inc: { assignmentLockVersion: 1 } },
          { session }
        );
        if (lock.matchedCount !== 1) {
          const error = new Error("A selected vehicle is no longer Active");
          error.status = 409;
          throw error;
        }
      }

      if (campaignData.vehicleCapacity !== null) {
        const existingVehicleIds = await Assignment.distinct("vehicle", {
          campaign: campaignData._id,
          status: { $in: ["Active", "Paused"] },
        }).session(session);
        const newlyAssignedCount = vehicleIds.filter(
          (vehicleId) =>
            !existingVehicleIds.some(
              (existingId) => String(existingId) === String(vehicleId)
            )
        ).length;
        if (
          existingVehicleIds.length + newlyAssignedCount >
          campaignData.vehicleCapacity
        ) {
          const error = new Error("Campaign vehicle capacity would be exceeded");
          error.status = 409;
          throw error;
        }
      }

      const conflict = await Assignment.findOne({
        vehicle: { $in: vehicleIds },
        status: "Active",
        startDate: { $lte: end },
        endDate: { $gte: start },
      })
        .session(session)
        .select("_id vehicle");
      if (conflict) {
        const error = new Error(
          "At least one selected vehicle already has an active assignment during these dates"
        );
        error.status = 409;
        throw error;
      }

      createdAssignments = await Assignment.create(assignments, { session });
      await Promise.all(
        createdAssignments.map((assignment) =>
          addAuditLog({
            req,
            action: "assignment.created",
            entityType: "VehicleAdAssignment",
            entityId: assignment._id,
            after: {
              campaign: assignment.campaign,
              vehicle: assignment.vehicle,
              status: assignment.status,
            },
            session,
          })
        )
      );
    });

    const partners = await Partner.find({
      vehicle: { $in: vehicleRecords.map((vehicle) => vehicle.vehicleNumber) },
    }).select("user vehicle");
    await Promise.all(
      partners
        .filter((partner) => partner.user)
        .map((partner) =>
          createNotificationSafely(
            {
              user: partner.user,
              role: "partner",
              title: "New advertisement assigned",
              message: `${campaignData.campaignName} is assigned to ${partner.vehicle}.`,
              type: "assignment",
              link: "/partner",
            },
            "Bulk assignment"
          )
        )
    );
    await notifyClientUsersSafely(
      {
        clientId: campaignData.clientId,
        title: "Campaign vehicles assigned",
        message: `${createdAssignments.length} vehicle(s) were assigned to ${campaignData.campaignName}.`,
        type: "assignment",
        link: "/client/vehicles",
      },
      "Bulk assignment"
    );

    return res.status(201).json({
      success: true,
      message: `${createdAssignments.length} assignments created successfully`,
      assignments: createdAssignments,
    });
  } catch (error) {
    const transactionsUnavailable =
      error.code === 20 ||
      error.codeName === "IllegalOperation" ||
      /Transaction numbers are only allowed|replica set/i.test(error.message);
    return res.status(
      error.status || (transactionsUnavailable ? 503 : 500)
    ).json({
      success: false,
      message: transactionsUnavailable
        ? "Bulk assignment requires MongoDB transactions. Configure MongoDB as a replica set."
        : error.message,
    });
  } finally {
    if (session) await session.endSession();
  }
};

// GET ALL ASSIGNMENTS - ADMIN
export const getAssignments = async (req, res) => {
  try {
    const assignments = await Assignment.find().sort({
      createdAt: -1,
    });

    res.status(200).json({
      success: true,
      total: assignments.length,
      assignments,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET LOGGED-IN PARTNER'S ASSIGNMENTS
export const getMyAssignments = async (req, res) => {
  try {
    const vehicle = await getPartnerVehicle(req.user._id);

    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: "Active partner vehicle not found",
      });
    }

    const assignments = await Assignment.find({
      vehicle: vehicle._id,
    })
      .sort({ startDate: -1, createdAt: -1 })
      .populate("campaign", "campaignName clientName description creativeFiles")
      .populate("campaign.creativeFiles", "originalName storedName mimeType")
      .populate("creativeFile", "originalName storedName mimeType");

    // GET TODAY'S DATE RANGE
    const today = new Date();

    const startOfToday = new Date(today);
    startOfToday.setHours(0, 0, 0, 0);

    const endOfToday = new Date(today);
    endOfToday.setHours(23, 59, 59, 999);

    // CURRENT ASSIGNMENT
    const currentAssignment = assignments.find((assignment) => {
      const startDate = new Date(assignment.startDate);
      const endDate = getAssignmentEndOfDay(assignment.endDate);

      return (
        ["Active", "Paused", "Stopped", "Completed"].includes(
          assignment.status
        ) &&
        startDate <= endOfToday &&
        endDate >= startOfToday
      );
    });

    // PREVIOUS ASSIGNMENTS
    const previousAssignments = assignments.filter((assignment) => {
      return (
        String(assignment._id) !== String(currentAssignment?._id) &&
        (getAssignmentEndOfDay(assignment.endDate) < startOfToday ||
          ["Paused", "Stopped", "Completed"].includes(assignment.status))
      );
    });

    // UPCOMING ASSIGNMENTS
    const upcomingAssignments = assignments.filter((assignment) => {
      return (
        assignment.status === "Active" &&
        new Date(assignment.startDate) > endOfToday
      );
    });

    res.status(200).json({
      success: true,
      message: "Partner assignments fetched successfully",

      vehicle: {
        vehicleNumber: vehicle.vehicleNumber,
        vehicleType: vehicle.vehicleType,
      },

      currentAssignment: currentAssignment
        ? {
            ...currentAssignment.toObject(),
            activeDays: getAssignmentActiveDays(currentAssignment),
          }
        : null,
      previousAssignments: previousAssignments.map((assignment) => ({
        ...assignment.toObject(),
        activeDays: getAssignmentActiveDays(assignment),
      })),
      upcomingAssignments,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// UPDATE ASSIGNMENT STATUS
export const updateAssignment = async (req, res) => {
  try {
    const { status, reason } = req.body;

    const assignment = await Assignment.findById(req.params.id);

    if (!assignment) {
      return res.status(404).json({
        success: false,
        message: "Assignment not found",
      });
    }

    if (!status || !allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid assignment status",
      });
    }

    const cleanReason =
      typeof reason === "string" ? reason.trim() : "";

    if (
      (status === "Paused" || status === "Stopped") &&
      !cleanReason
    ) {
      return res.status(400).json({
        success: false,
        message: `Reason is required to ${status.toLowerCase()} an assignment`,
      });
    }

    if (assignment.status === status) {
      return res.status(200).json({
        success: true,
        message: "Assignment already has this status",
        assignment,
      });
    }

    const oldStatus = assignment.status;
    assignment.status = status;
    assignment.statusReason = cleanReason;

    assignment.statusHistory.push({
      status,
      reason: cleanReason,
      changedAt: new Date(),
    });

    await assignment.save();
    await addAuditLog({
      req,
      action: "ASSIGNMENT_STATUS_CHANGED",
      entityType: "VehicleAdAssignment",
      entityId: assignment._id,
      before: { status: oldStatus },
      after: { status },
      reason: cleanReason,
    });
    const partner = await Partner.findOne({
      vehicle: assignment.vehicleNumber,
    });
    if (partner?.user) {
      await createNotificationSafely(
        {
          user: partner.user,
          role: "partner",
          title: "Advertisement status updated",
          message: `${assignment.campaignName} is now ${status.toLowerCase()}.`,
          type: "assignment",
          link: "/partner",
        },
        "Assignment status"
      );
    }
    const campaign = await Campaign.findById(assignment.campaign).select("clientId");
    if (campaign?.clientId) {
      await notifyClientUsersSafely(
        {
          clientId: campaign.clientId,
          title: "Campaign vehicle status updated",
          message: `${assignment.vehicleNumber} is now ${status.toLowerCase()}.`,
          type: "assignment",
          link: "/client/vehicles",
        },
        "Assignment status"
      );
    }

    if (["Stopped", "Completed", "Paused"].includes(status)) {
      const partner = await Partner.findOne({ vehicle: assignment.vehicleNumber });
      if (partner) {
        const activeDays = getAssignmentActiveDays(assignment);
        const dailyRate = Number(assignment.partnerDailyRate || 0);
        const amount = activeDays * dailyRate;

        let earning = await Earning.findOne({ assignment: assignment._id });
        if (earning) {
          if (earning.status === "Pending") {
            earning.activeDays = activeDays;
            earning.dailyRate = dailyRate;
            earning.amount = amount;
            await earning.save();
          }
        } else if (activeDays > 0) {
          await Earning.create({
            assignment: assignment._id,
            partnerId: partner._id,
            partner: partner.name,
            vehicle: assignment.vehicleNumber,
            campaign: assignment.campaignName,
            activeDays,
            dailyRate,
            amount,
            status: "Pending",
          });
        }
      }
    }

    res.status(200).json({
      success: true,
      message: `Assignment status changed to ${status} successfully`,
      assignment,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// REPLACE ASSIGNMENT
export const replaceAssignment = async (req, res) => {
  let newAssignment;

  try {
    const { vehicle: newVehicleId, reason } = req.body;

    const cleanReason =
      typeof reason === "string" ? reason.trim() : "";

    if (!newVehicleId || !cleanReason) {
      return res.status(400).json({
        success: false,
        message: "New vehicle and replacement reason are required",
      });
    }

    const oldAssignment = await Assignment.findById(req.params.id);

    if (!oldAssignment) {
      return res.status(404).json({
        success: false,
        message: "Old assignment not found",
      });
    }

    if (!["Active", "Paused"].includes(oldAssignment.status)) {
      return res.status(400).json({
        success: false,
        message: "Only Active or Paused assignments can be replaced",
      });
    }

    if (oldAssignment.replacementAssignment) {
      return res.status(400).json({
        success: false,
        message: "This assignment has already been replaced",
      });
    }

    if (String(oldAssignment.vehicle) === String(newVehicleId)) {
      return res.status(400).json({
        success: false,
        message: "Please select a different vehicle",
      });
    }

    const campaignData = await Campaign.findById(
      oldAssignment.campaign
    );

    const newVehicle = await Vehicle.findById(newVehicleId);

    if (!campaignData || !newVehicle) {
      return res.status(404).json({
        success: false,
        message: "Campaign or new vehicle not found",
      });
    }

    if (newVehicle.status !== "Active") {
      return res.status(400).json({
        success: false,
        message: "New vehicle must be Active",
      });
    }

    if (campaignData.vehicleCapacity !== null) {
      const currentCampaignVehicles = await Assignment.distinct("vehicle", {
        campaign: campaignData._id,
        status: { $in: ["Active", "Paused"] },
      });
      const oldVehicleHasOtherAssignment = await Assignment.exists({
        campaign: campaignData._id,
        vehicle: oldAssignment.vehicle,
        _id: { $ne: oldAssignment._id },
        status: { $in: ["Active", "Paused"] },
      });
      const nextCount =
        currentCampaignVehicles.length -
        (oldVehicleHasOtherAssignment ? 0 : 1) +
        (currentCampaignVehicles.some(
          (vehicleId) => String(vehicleId) === String(newVehicle._id)
        )
          ? 0
          : 1);
      if (nextCount > campaignData.vehicleCapacity) {
        return res.status(409).json({
          success: false,
          message: "Campaign vehicle capacity has been reached",
        });
      }
    }

    const conflict = await Assignment.findOne({
      vehicle: newVehicleId,
      status: "Active",
      startDate: { $lte: oldAssignment.endDate },
      endDate: { $gte: oldAssignment.startDate },
    });

    if (conflict) {
      return res.status(400).json({
        success: false,
        message:
          "New vehicle already has an active assignment during these dates",
      });
    }

    newAssignment = await Assignment.create({
      campaign: oldAssignment.campaign,
      campaignName: oldAssignment.campaignName,
      vehicle: newVehicle._id,
      vehicleNumber: newVehicle.vehicleNumber,
      partnerName: newVehicle.partnerName,
      startDate: oldAssignment.startDate,
      endDate: oldAssignment.endDate,
      partnerDailyRate: oldAssignment.partnerDailyRate,
      status: "Active",
      replacedFrom: oldAssignment._id,
      statusHistory: [
        {
          status: "Active",
          reason: `Created as replacement. Reason: ${cleanReason}`,
          changedAt: new Date(),
        },
      ],
    });

    const previousStatus = oldAssignment.status;
    oldAssignment.status = "Stopped";
    oldAssignment.statusReason = `Replacement: ${cleanReason}`;
    oldAssignment.replacementReason = cleanReason;
    oldAssignment.replacementAssignment = newAssignment._id;

    oldAssignment.statusHistory.push({
      status: "Stopped",
      reason: `Replaced. Reason: ${cleanReason}`,
      changedAt: new Date(),
    });

    await oldAssignment.save();
    await addAuditLog({
      req,
      action: "assignment.replaced",
      entityType: "VehicleAdAssignment",
      entityId: oldAssignment._id,
      before: { status: previousStatus, vehicle: oldAssignment.vehicle },
      after: {
        status: oldAssignment.status,
        replacementAssignment: newAssignment._id,
      },
      reason: cleanReason,
    });

    res.status(200).json({
      success: true,
      message: "Assignment replaced successfully",
      oldAssignment,
      newAssignment,
    });
  } catch (error) {
    if (newAssignment?._id) {
      await Assignment.findByIdAndDelete(newAssignment._id);
    }

    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// UPLOAD INSTALLATION PHOTO - PARTNER
export const uploadInstallationPhoto = async (req, res) => {
  try {
    const { photoUrl, latitude, longitude } = req.body;

    if (
      typeof photoUrl !== "string" ||
      !/^\/api\/files\/[A-Za-z0-9._-]+$/.test(photoUrl)
    ) {
      return res.status(400).json({
        success: false,
        message: "Upload an installation photo through the secure file endpoint",
      });
    }
    if (
      (latitude !== undefined &&
        latitude !== "" &&
        (!Number.isFinite(Number(latitude)) ||
          Number(latitude) < -90 ||
          Number(latitude) > 90)) ||
      (longitude !== undefined &&
        longitude !== "" &&
        (!Number.isFinite(Number(longitude)) ||
          Number(longitude) < -180 ||
          Number(longitude) > 180))
    ) {
      return res.status(400).json({
        success: false,
        message: "Installation coordinates are invalid",
      });
    }

    const vehicle = await getPartnerVehicle(req.user._id);

    if (!vehicle) {
      return res.status(403).json({
        success: false,
        message: "Active partner vehicle not found",
      });
    }

    const assignment = await Assignment.findOne({
      _id: req.params.id,
      vehicle: vehicle._id,
    });

    if (!assignment) {
      return res.status(404).json({
        success: false,
        message: "Assignment not found for your vehicle",
      });
    }

    if (!["Active", "Paused"].includes(assignment.status)) {
      return res.status(400).json({
        success: false,
        message: "Photo cannot be uploaded for this assignment",
      });
    }

    const storedName = photoUrl.trim().split("/").pop();
    const photoRecord = await FileRecord.findOne({
      storedName,
      owner: req.user._id,
      category: "installation_photo",
    });
    if (!photoRecord) {
      return res.status(403).json({
        success: false,
        message: "Installation photo must be uploaded from your account",
      });
    }
    if (!photoRecord.mimeType?.startsWith("image/")) {
      return res.status(400).json({
        success: false,
        message: "Installation evidence must be an image",
      });
    }

    assignment.installationPhoto = photoUrl.trim();
    assignment.installationPhotoUploadedAt = new Date();
    assignment.installationInstaller = req.user.name || "Partner";

    assignment.installationLatitude =
      latitude !== undefined && latitude !== ""
        ? Number(latitude)
        : null;

    assignment.installationLongitude =
      longitude !== undefined && longitude !== ""
        ? Number(longitude)
        : null;

    assignment.verificationStatus = "Pending";
    assignment.verificationReason = "";
    assignment.verifiedAt = null;
    assignment.verifiedBy = null;

    await assignment.save();
    await addAuditLog({
      req,
      action: "assignment.installation_photo_submitted",
      entityType: "VehicleAdAssignment",
      entityId: assignment._id,
      after: {
        installationPhotoUploadedAt: assignment.installationPhotoUploadedAt,
        installationLatitude: assignment.installationLatitude,
        installationLongitude: assignment.installationLongitude,
      },
    });

    res.status(200).json({
      success: true,
      message: "Installation photo submitted for verification",
      assignment,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// ADMIN VERIFY INSTALLATION PHOTO
export const verifyInstallationPhoto = async (req, res) => {
  try {
    const { status, reason } = req.body;

    if (!["Approved", "Rejected"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be Approved or Rejected",
      });
    }

    const cleanReason =
      typeof reason === "string" ? reason.trim() : "";

    if (status === "Rejected" && !cleanReason) {
      return res.status(400).json({
        success: false,
        message: "Rejection reason is required",
      });
    }

    const assignment = await Assignment.findById(req.params.id);

    if (!assignment) {
      return res.status(404).json({
        success: false,
        message: "Assignment not found",
      });
    }

    if (!assignment.installationPhoto) {
      return res.status(400).json({
        success: false,
        message: "No installation photo has been submitted",
      });
    }

    if (assignment.verificationStatus !== "Pending") {
      return res.status(400).json({
        success: false,
        message: "This photo is not waiting for verification",
      });
    }

    assignment.verificationStatus = status;
    assignment.verificationReason =
      status === "Rejected" ? cleanReason : "";

    assignment.verifiedAt = new Date();
    assignment.verifiedBy = req.user?._id || null;

    await assignment.save();
    await addAuditLog({
      req,
      action: "assignment.installation_photo_verified",
      entityType: "VehicleAdAssignment",
      entityId: assignment._id,
      after: {
        verificationStatus: assignment.verificationStatus,
        verificationReason: assignment.verificationReason,
      },
      reason: cleanReason,
    });
    const partner = await Partner.findOne({
      vehicle: assignment.vehicleNumber,
    });
    if (partner?.user) {
      await createNotificationSafely(
        {
          user: partner.user,
          role: "partner",
          title: `Installation photo ${status.toLowerCase()}`,
          message:
            status === "Approved"
              ? "Your installation photo was approved."
              : `Your installation photo was rejected: ${cleanReason}`,
          type: status === "Approved" ? "success" : "warning",
          link: "/partner",
        },
        "Installation verification"
      );
    }

    res.status(200).json({
      success: true,
      message: `Installation photo ${status.toLowerCase()} successfully`,
      assignment,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// DELETE ASSIGNMENT
export const deleteAssignment = async (req, res) => {
  try {
    const assignment = await Assignment.findById(req.params.id);

    if (!assignment) {
      return res.status(404).json({
        success: false,
        message: "Assignment not found",
      });
    }

    const hasEarning = await Earning.exists({ assignment: assignment._id });
    const hasOperationalHistory =
      assignment.status !== "Pending" ||
      Boolean(assignment.installationPhoto) ||
      (assignment.statusHistory || []).some(
        (entry) => entry.status !== "Pending"
      );
    if (hasEarning || hasOperationalHistory) {
      return res.status(409).json({
        success: false,
        message:
          "Assignments with operational or earning history cannot be deleted. Update their status instead.",
      });
    }

    await assignment.deleteOne();
    await addAuditLog({
      req,
      action: "assignment.deleted",
      entityType: "VehicleAdAssignment",
      entityId: assignment._id,
      before: {
        campaignName: assignment.campaignName,
        vehicleNumber: assignment.vehicleNumber,
        status: assignment.status,
      },
    });

    res.status(200).json({
      success: true,
      message: "Assignment deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
