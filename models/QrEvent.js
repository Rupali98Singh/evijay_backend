import mongoose from "mongoose";

const qrEventSchema = new mongoose.Schema(
  {
    campaign: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Campaign",
      required: true,
      index: true,
    },
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Client",
      default: null,
      index: true,
    },
    qrCode: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    vehicleNumber: {
      type: String,
      default: "",
      uppercase: true,
      trim: true,
    },
    eventType: {
      type: String,
      enum: ["scan", "lead", "coupon_claim", "coupon_redeem", "website_click"],
      required: true,
      index: true,
    },
    visitorHash: {
      type: String,
      default: "",
      index: true,
    },
    deviceType: {
      type: String,
      enum: ["Mobile", "Desktop", "Tablet", "Other"],
      default: "Mobile",
    },
    city: {
      type: String,
      default: "",
      trim: true,
    },
    leadName: {
      type: String,
      default: "",
      trim: true,
    },
    leadPhone: {
      type: String,
      default: "",
      trim: true,
    },
    leadEmail: {
      type: String,
      default: "",
      trim: true,
      lowercase: true,
    },
    couponCode: {
      type: String,
      default: "",
      trim: true,
      uppercase: true,
    },
    orderValue: {
      type: Number,
      min: 0,
      default: 0,
    },
    redeemed: {
      type: Boolean,
      default: false,
    },
    redeemedAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },
    userAgent: {
      type: String,
      default: "",
    },
  },
  { timestamps: true }
);

qrEventSchema.index({ campaign: 1, eventType: 1, createdAt: -1 });

const QrEvent =
  mongoose.models.QrEvent || mongoose.model("QrEvent", qrEventSchema);

export default QrEvent;
