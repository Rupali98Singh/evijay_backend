
import mongoose from "mongoose";

const paymentStatusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, enum: ["Paid", "Pending", "Voided"], required: true },
    changedAt: { type: Date, default: Date.now },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    transactionReference: { type: String, default: "" },
    reason: { type: String, default: "" },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    clientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Client",
      default: null,
    },
    campaignId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Campaign",
      default: null,
    },
    client: {
      type: String,
      required: true,
      trim: true,
    },
    campaign: {
      type: String,
      required: true,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    date: {
      type: Date,
      required: true,
    },
    method: {
      type: String,
      enum: ["UPI", "Bank Transfer", "Cash", "Card", "Razorpay", "Netbanking"],
      default: "UPI",
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Invoice",
      default: null,
    },
    razorpayOrderId: {
      type: String,
      default: "",
      trim: true,
    },
    razorpayPaymentId: {
      type: String,
      default: "",
      trim: true,
    },
    razorpaySignature: {
      type: String,
      default: "",
      trim: true,
    },
    status: {
      type: String,
      enum: ["Paid", "Pending", "Voided"],
      default: "Pending",
    },
    transactionReference: {
      type: String,
      default: "",
      trim: true,
    },
    statusHistory: {
      type: [paymentStatusHistorySchema],
      default: [],
    },
    voidReason: { type: String, default: "" },
    voidedAt: { type: Date, default: null },
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

const Payment =
  mongoose.models.Payment ||
  mongoose.model("Payment", paymentSchema);

export default Payment;
