
import crypto from "crypto";
import mongoose from "mongoose";

const generateQrCode = () => `EVJ-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

const campaignSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Client",
      default: null,
    },
    campaignName: {
      type: String,
      required: true,
      trim: true,
    },
    clientName: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: "",
    },
    city: {
      type: String,
      default: "",
      trim: true,
    },
    targetAreas: {
      type: [String],
      default: [],
    },
    billingModel: {
      type: String,
      enum: ["Per Vehicle Per Day", "Fixed Package", "Negotiated"],
      default: "Negotiated",
    },
    printDetails: {
      type: String,
      default: "",
      trim: true,
    },
    creativeFiles: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "FileRecord",
    }],
    budget: {
      type: Number,
      required: true,
      min: 0,
    },
    taxRate: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    // Profit model: share of the client's pre-GST rate paid to partners, plus direct costs.
    partnerSharePercent: {
      type: Number,
      min: 0,
      max: 100,
      default: 35,
    },
    printInstallCostPerVehicle: {
      type: Number,
      min: 0,
      default: 0,
    },
    overheadPerVehicleDay: {
      type: Number,
      min: 0,
      default: 0,
    },
    vehicleCapacity: {
      type: Number,
      min: 0,
      default: null,
    },
    assignmentLockVersion: {
      type: Number,
      default: 0,
      select: false,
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
      enum: ["Draft", "Active", "Completed", "Paused"],
      default: "Draft",
    },
    qrCode: {
      type: String,
      trim: true,
      uppercase: true,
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
    scanLandingMode: {
      type: String,
      enum: ["landing", "direct"],
      default: "landing",
    },
    estimatedOrderValue: {
      type: Number,
      min: 0,
      default: 500,
    },
    manualConversions: {
      type: Number,
      min: 0,
      default: 0,
    },
  },
  { timestamps: true }
);

campaignSchema.index(
  { qrCode: 1 },
  { unique: true, partialFilterExpression: { qrCode: { $type: "string" } } }
);

campaignSchema.pre("save", function () {
  if (!this.qrCode) {
    this.qrCode = generateQrCode();
  }
});

const Campaign =
  mongoose.models.Campaign ||
  mongoose.model("Campaign", campaignSchema);

export default Campaign;
