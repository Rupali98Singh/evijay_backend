import mongoose from "mongoose";

const fileRecordSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  clientId: { type: mongoose.Schema.Types.ObjectId, ref: "Client", default: null },
  partnerId: { type: mongoose.Schema.Types.ObjectId, ref: "Partner", default: null },
  campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign", default: null, index: true },
  category: {
    type: String,
    enum: ["creative", "vehicle_photo", "driver_photo", "client_logo", "identity_document", "installation_photo", "invoice", "other"],
    default: "other",
  },
  originalName: { type: String, required: true },
  storedName: { type: String, required: true, unique: true },
  storageProvider: { type: String, enum: ["local", "s3"], default: "local" },
  storageKey: { type: String, default: "" },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true },
}, { timestamps: true });

export default mongoose.models.FileRecord || mongoose.model("FileRecord", fileRecordSchema);
