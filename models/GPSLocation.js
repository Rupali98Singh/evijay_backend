import mongoose from "mongoose";

const gpsLocationSchema = new mongoose.Schema({
  vehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", required: true, index: true },
  vehicleNumber: { type: String, required: true, trim: true },
  latitude: { type: Number, required: true, min: -90, max: 90 },
  longitude: { type: Number, required: true, min: -180, max: 180 },
  accuracy: { type: Number, default: null },
  speed: { type: Number, default: null },
  source: { type: String, enum: ["partner", "admin", "device"], default: "partner" },
  recordedAt: { type: Date, default: Date.now, index: true },
}, { timestamps: true });

const GPSLocation = mongoose.models.GPSLocation || mongoose.model("GPSLocation", gpsLocationSchema);
export default GPSLocation;
