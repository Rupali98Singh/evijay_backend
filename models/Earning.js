
import mongoose from "mongoose";

const earningSchema = new mongoose.Schema(
  {
    assignment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Assignment",
      default: null,
    },
    partnerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Partner",
      default: null,
      index: true,
    },
    partner: {
      type: String,
      required: true,
      trim: true,
    },
    vehicle: {
      type: String,
      required: true,
      trim: true,
    },
    campaign: {
      type: String,
      required: true,
      trim: true,
    },
    activeDays: {
      type: Number,
      required: true,
      min: 0,
    },
    dailyRate: {
      type: Number,
      required: true,
      min: 0,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: ["Paid", "Pending", "Voided"],
      default: "Pending",
    },
    payoutHistory: [{
      event: { type: String, enum: ["paid", "voided"], required: true },
      amount: { type: Number, required: true, min: 0 },
      paidAt: { type: Date, default: null },
      method: { type: String, default: "" },
      transactionReference: { type: String, default: "" },
      reason: { type: String, default: "" },
      recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      recordedAt: { type: Date, default: Date.now },
    }],
    paidAt: { type: Date, default: null },
    paymentMethod: { type: String, default: "" },
    transactionReference: { type: String, default: "" },
    voidReason: { type: String, default: "" },
    voidedAt: { type: Date, default: null },
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

const Earning =
  mongoose.models.Earning ||
  mongoose.model("Earning", earningSchema);

export default Earning;
