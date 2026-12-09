import mongoose from "mongoose";

// One payout batch = one real bank/UPI transfer to one partner that settles
// several pending earning rows. Used for reconciliation against bank statements.
const payoutBatchSchema = new mongoose.Schema(
  {
    batchNo: { type: String, unique: true, required: true },
    partnerId: { type: mongoose.Schema.Types.ObjectId, ref: "Partner", required: true, index: true },
    partnerName: { type: String, required: true, trim: true },
    earnings: [{ type: mongoose.Schema.Types.ObjectId, ref: "Earning" }],
    totalAmount: { type: Number, required: true, min: 0 },
    method: { type: String, enum: ["Bank Transfer", "UPI", "Cash", "Other"], required: true },
    transactionReference: { type: String, required: true, trim: true, maxlength: 120 },
    paidAt: { type: Date, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reconciled: { type: Boolean, default: false },
    reconciledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const PayoutBatch =
  mongoose.models.PayoutBatch || mongoose.model("PayoutBatch", payoutBatchSchema);

export default PayoutBatch;
