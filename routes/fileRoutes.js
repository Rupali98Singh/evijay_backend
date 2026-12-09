import express from "express";
import multer from "multer";
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";
import FileRecord from "../models/FileRecord.js";
import Campaign from "../models/Campaign.js";
import Client from "../models/Client.js";
import Partner from "../models/Partner.js";
import Assignment from "../models/Assignment.js";
import Vehicle from "../models/Vehicle.js";
import { addAuditLog } from "../utils/audit.js";
import {
  getS3DownloadUrl,
  isS3Configured,
  removeFromS3,
  uploadToS3,
} from "../utils/objectStorage.js";

const router = express.Router();
const uploadDirectory = path.resolve("uploads");
const maxFileSize = Number(process.env.UPLOAD_MAX_MB || 10) * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxFileSize, files: 5 },
  fileFilter: (req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
    cb(
      allowed.includes(file.mimetype)
        ? null
        : new Error("Only JPG, PNG, WEBP and PDF files are allowed"),
      allowed.includes(file.mimetype)
    );
  },
});

router.use(authMiddleware);

router.post("/upload", roleMiddleware("admin", "operations_admin", "partner", "client"), upload.single("file"), async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: "File is required" });

  const category = ["creative", "vehicle_photo", "driver_photo", "client_logo", "identity_document", "installation_photo", "invoice", "other"].includes(req.body.category)
    ? req.body.category
    : "other";
  const extension = path.extname(req.file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, "");
  const storedName = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${extension}`;
  const storageKey = `${category}/${storedName}`;
  let campaign = null;
  let uploadClient = null;
  let uploadVehicle = null;
  let uploadPartner = null;
  let uploadDriverPartner = null;
  let uploadVehiclePartner = null;
  let previousClientLogo = "";
  let previousVehiclePhoto = "";
  let previousPartnerImage = "";
  if (category === "creative") {
    if (!["admin", "super_admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Only administrators can upload campaign creatives" });
    }
    if (!req.body.campaignId) {
      return res.status(400).json({ success: false, message: "Campaign is required for a creative" });
    }
    campaign = await Campaign.findById(req.body.campaignId);
    if (!campaign) {
      return res.status(404).json({ success: false, message: "Campaign not found" });
    }
  }
  if (category === "client_logo") {
    if (!["admin", "super_admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Only administrators can upload client logos" });
    }
    if (!req.file.mimetype.startsWith("image/") || !req.body.clientId) {
      return res.status(400).json({ success: false, message: "An image and client are required for a logo" });
    }
    uploadClient = await Client.findById(req.body.clientId);
    if (!uploadClient) {
      return res.status(404).json({ success: false, message: "Client not found" });
    }
  }
  if (category === "vehicle_photo") {
    if (!["admin", "super_admin", "operations_admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Only operations staff can upload vehicle photos" });
    }
    if (!req.file.mimetype.startsWith("image/") || !req.body.vehicleId) {
      return res.status(400).json({ success: false, message: "An image and vehicle are required" });
    }
    uploadVehicle = await Vehicle.findById(req.body.vehicleId);
    if (!uploadVehicle) {
      return res.status(404).json({ success: false, message: "Vehicle not found" });
    }
    uploadVehiclePartner = await Partner.findOne({ vehicle: uploadVehicle.vehicleNumber }).select("_id");
  }
  if (category === "driver_photo") {
    if (!["admin", "super_admin", "operations_admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Only operations staff can upload driver photos" });
    }
    if (!req.file.mimetype.startsWith("image/") || !req.body.partnerId) {
      return res.status(400).json({ success: false, message: "An image and partner are required" });
    }
    uploadDriverPartner = await Partner.findById(req.body.partnerId);
    if (!uploadDriverPartner) {
      return res.status(404).json({ success: false, message: "Partner not found" });
    }
  }
  if (category === "identity_document") {
    if (!["admin", "super_admin"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Only administrators can upload identity documents" });
    }
    if (!req.body.partnerId) {
      return res.status(400).json({ success: false, message: "Partner is required for an identity document" });
    }
    uploadPartner = await Partner.findById(req.body.partnerId);
    if (!uploadPartner) {
      return res.status(404).json({ success: false, message: "Partner not found" });
    }
  }
  const useS3 = isS3Configured();
  let uploaded = false;
  let record = null;

  try {
    if (!useS3 && process.env.NODE_ENV === "production") {
      return res.status(503).json({
        success: false,
        message: "Cloud file storage is required in production. Configure AWS_S3_BUCKET and AWS_REGION.",
      });
    }
    if (useS3) {
      await uploadToS3({ key: storageKey, file: req.file });
      uploaded = true;
    } else {
      await fs.mkdir(uploadDirectory, { recursive: true });
      await fs.writeFile(path.join(uploadDirectory, storedName), req.file.buffer);
    }

    record = await FileRecord.create({
      owner: req.user._id,
      clientId: campaign?.clientId || uploadClient?._id || req.user.clientId || null,
      partnerId: uploadPartner?._id || uploadDriverPartner?._id || uploadVehiclePartner?._id || req.body.partnerId || null,
      campaignId: campaign?._id || null,
      category,
      originalName: req.file.originalname,
      storedName,
      storageProvider: useS3 ? "s3" : "local",
      storageKey,
      mimeType: req.file.mimetype,
      size: req.file.size,
    });
    if (campaign) {
      campaign.creativeFiles.addToSet(record._id);
      await campaign.save();
      await addAuditLog({
        req,
        action: "campaign.creative_uploaded",
        entityType: "campaign",
        entityId: campaign._id,
        after: { fileId: record._id, fileName: record.originalName },
      });
    }
    if (uploadClient) {
      previousClientLogo = uploadClient.logo || "";
      uploadClient.logo = `/api/files/${record.storedName}`;
      await uploadClient.save();
      await addAuditLog({
        req,
        action: "client.logo_uploaded",
        entityType: "client",
        entityId: uploadClient._id,
        after: { fileId: record._id, fileName: record.originalName },
      });
    }
    if (uploadVehicle) {
      previousVehiclePhoto = uploadVehicle.vehiclePhoto || "";
      uploadVehicle.vehiclePhoto = `/api/files/${record.storedName}`;
      await uploadVehicle.save();
      await addAuditLog({
        req,
        action: "vehicle.photo_uploaded",
        entityType: "vehicle",
        entityId: uploadVehicle._id,
        after: { fileId: record._id, fileName: record.originalName },
      });
    }
    if (uploadDriverPartner) {
      previousPartnerImage = uploadDriverPartner.profileImage || "";
      uploadDriverPartner.profileImage = `/api/files/${record.storedName}`;
      await uploadDriverPartner.save();
      await addAuditLog({
        req,
        action: "partner.driver_photo_uploaded",
        entityType: "partner",
        entityId: uploadDriverPartner._id,
        after: { fileId: record._id, fileName: record.originalName },
      });
    }
    if (uploadPartner) {
      uploadPartner.identityDocuments.addToSet(record._id);
      await uploadPartner.save();
      await addAuditLog({
        req,
        action: "partner.identity_document_uploaded",
        entityType: "partner",
        entityId: uploadPartner._id,
        after: { fileId: record._id, fileName: record.originalName },
      });
    }
    return res.status(201).json({
      success: true,
      file: record,
      downloadUrl: `/api/files/${record.storedName}`,
    });
  } catch (error) {
    if (record && campaign) {
      campaign.creativeFiles.pull(record._id);
      await campaign.save().catch((cleanupError) => {
        console.error("Unable to remove incomplete campaign creative reference:", cleanupError.message);
      });
    }
    if (uploadClient && record) {
      uploadClient.logo = previousClientLogo;
      await uploadClient.save().catch((cleanupError) => {
        console.error("Unable to restore the client logo after failed upload:", cleanupError.message);
      });
    }
    if (uploadVehicle && record) {
      uploadVehicle.vehiclePhoto = previousVehiclePhoto;
      await uploadVehicle.save().catch((cleanupError) => {
        console.error("Unable to restore vehicle photo after failed upload:", cleanupError.message);
      });
    }
    if (uploadDriverPartner && record) {
      uploadDriverPartner.profileImage = previousPartnerImage;
      await uploadDriverPartner.save().catch((cleanupError) => {
        console.error("Unable to restore the partner photo after failed upload:", cleanupError.message);
      });
    }
    if (uploadPartner && record) {
      uploadPartner.identityDocuments.pull(record._id);
      await uploadPartner.save().catch((cleanupError) => {
        console.error("Unable to remove the incomplete identity document reference:", cleanupError.message);
      });
    }
    if (record) {
      await FileRecord.findByIdAndDelete(record._id).catch((cleanupError) => {
        console.error("Unable to remove incomplete file record:", cleanupError.message);
      });
    }
    if (uploaded) {
      try {
        await removeFromS3(storageKey);
      } catch (cleanupError) {
        console.error("Unable to remove incomplete S3 upload:", cleanupError.message);
      }
    } else if (!useS3) {
      await fs.rm(path.join(uploadDirectory, storedName), { force: true }).catch((cleanupError) => {
        console.error("Unable to remove incomplete local upload:", cleanupError.message);
      });
    }
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
});

router.get("/:storedName", async (req, res) => {
  try {
    const record = await FileRecord.findOne({ storedName: req.params.storedName });
    if (!record) return res.status(404).json({ success: false, message: "File not found" });
    const staffFileCategories = {
      operations_admin: ["creative", "vehicle_photo", "driver_photo", "installation_photo"],
      finance_admin: ["invoice"],
    };
    const isRootAdmin = ["admin", "super_admin"].includes(req.user.role);
    const hasStaffCategoryAccess = staffFileCategories[req.user.role]?.includes(record.category);
    const isOwner = String(record.owner) === String(req.user._id);
    let clientId = req.user.clientId;
    if (req.user.role === "client" && !clientId) {
      const client = await Client.findOne({
        email: String(req.user.email || "").toLowerCase(),
      }).select("_id");
      clientId = client?._id;
    }
    const isSameClient =
      clientId && record.clientId && String(clientId) === String(record.clientId);
    let isAssignedPartnerCreative = false;
    if (
      req.user.role === "partner" &&
      record.category === "creative" &&
      record.campaignId
    ) {
      const partner = await Partner.findOne({
        user: req.user._id,
        status: "Active",
      }).select("vehicle");
      if (partner) {
        isAssignedPartnerCreative = Boolean(
          await Assignment.exists({
            campaign: record.campaignId,
            vehicleNumber: partner.vehicle,
          })
        );
      }
      const isOwnPartnerFile =
        req.user.role === "partner" &&
        ["vehicle_photo", "driver_photo", "identity_document"].includes(record.category) &&
        record.partnerId &&
        (await Partner.exists({
          _id: record.partnerId,
          user: req.user._id,
          status: "Active",
        }));
    }
    if (
      !isRootAdmin &&
      !hasStaffCategoryAccess &&
      !isOwner &&
      !isSameClient &&
      !isAssignedPartnerCreative &&
      !isOwnPartnerFile
    ) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }

    if (record.storageProvider === "s3") {
      const url = await getS3DownloadUrl({
        key: record.storageKey || `${record.category}/${record.storedName}`,
        fileName: record.originalName,
        contentType: record.mimeType,
      });
      return res.redirect(url);
    }

    const filePath = path.join(uploadDirectory, record.storedName);
    try {
      await fs.access(filePath);
    } catch {
      return res.status(404).json({ success: false, message: "File unavailable" });
    }
    res.setHeader("Content-Disposition", `inline; filename="${record.originalName.replace(/["\\]/g, "")}"`);
    res.setHeader("Content-Type", record.mimeType);
    return res.sendFile(filePath);
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
});

export default router;
