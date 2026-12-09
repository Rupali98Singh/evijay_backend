import mongoose from "mongoose";

const campaignRequestSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Client",
      required: true,
      index: true,
    },
    clientName: {
      type: String,
      required: true,
      trim: true,
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    campaignName: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },
    city: {
      type: String,
      required: true,
      trim: true,
    },
    targetAreas: {
      type: [String],
      default: [],
    },
    vehiclesNeeded: {
      type: Number,
      required: true,
      min: 1,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    billingModel: {
      type: String,
      enum: ["Per Vehicle Per Day", "Fixed Package", "Negotiated"],
      default: "Per Vehicle Per Day",
    },
    proposedBudget: {
      type: Number,
      required: true,
      min: 1,
    },
    destinationUrl: {
      type: String,
      default: "",
      trim: true,
    },
    promoCode: {
      type: String,
      default: "",
      trim: true,
      uppercase: true,
    },
    offerTitle: {
      type: String,
      default: "",
      trim: true,
    },
    status: {
      type: String,
      enum: ["Pending", "Approved", "Rejected"],
      default: "Pending",
    },
    adminRemarks: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },
    convertedCampaignId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Campaign",
      default: null,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

const CampaignRequest =
  mongoose.models.CampaignRequest ||
  mongoose.model("CampaignRequest", campaignRequestSchema);

export default CampaignRequest;
