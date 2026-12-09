
import mongoose from "mongoose";

const statusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ["Active", "Pending", "Paused", "Stopped", "Completed"],
      required: true,
    },
    reason: {
      type: String,
      default: "",
      trim: true,
    },
    changedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const assignmentSchema = new mongoose.Schema(
  {
    campaign: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Campaign",
      required: true,
    },
    campaignName: {
      type: String,
      required: true,
      trim: true,
    },
    vehicle: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vehicle",
      required: true,
    },
    vehicleNumber: {
      type: String,
      required: true,
      trim: true,
    },
    partnerName: {
      type: String,
      required: true,
      trim: true,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ["Active", "Pending", "Paused", "Stopped", "Completed"],
      default: "Active",
    },
    statusReason: {
      type: String,
      default: "",
      trim: true,
    },
    partnerDailyRate: {
      type: Number,
      default: 0,
      min: 0,
    },
    creativeFile: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FileRecord",
      default: null,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },

    // Replacement details
    replacementReason: {
      type: String,
      default: "",
      trim: true,
    },
    replacementAssignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Assignment",
      default: null,
    },
    replacedFrom: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Assignment",
      default: null,
    },

    // Installation photo details
    installationPhoto: {
      type: String,
      default: "",
    },
    installationPhotoUploadedAt: {
      type: Date,
      default: null,
    },
    installationInstaller: {
      type: String,
      default: "",
      trim: true,
    },

    // Optional GPS location
    installationLatitude: {
      type: Number,
      default: null,
    },
    installationLongitude: {
      type: Number,
      default: null,
    },

    // Admin verification details
    verificationStatus: {
      type: String,
      enum: ["Not Submitted", "Pending", "Approved", "Rejected"],
      default: "Not Submitted",
    },
    verificationReason: {
      type: String,
      default: "",
      trim: true,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

const Assignment =
  mongoose.models.Assignment ||
  mongoose.model("Assignment", assignmentSchema);

export default Assignment;
