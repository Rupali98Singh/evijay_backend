
import mongoose from "mongoose";

const vehicleSchema = new mongoose.Schema(
  {
    vehicleId: {
      type: String,
      uppercase: true,
      trim: true,
      default: undefined,
    },
    vehicleNumber: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },

    vehicleType: {
      type: String,
      default: "E-Rickshaw",
    },

    partnerName: {
      type: String,
      required: true,
      trim: true,
    },

    partnerPhone: {
      type: String,
      required: true,
      trim: true,
    },
    vehiclePhoto: {
      type: String,
      default: "",
      trim: true,
    },

    city: {
      type: String,
      required: true,
      trim: true,
    },

    // Existing GPS field (keep compatibility)
    gps: {
      type: String,
      enum: ["Online", "Offline"],
      default: "Offline",
    },

    // New GPS tracking fields
    gpsStatus: {
      type: String,
      enum: ["Online", "Stale", "Unavailable"],
      default: "Unavailable",
    },

    latitude: {
      type: Number,
      default: null,
    },

    longitude: {
      type: Number,
      default: null,
    },

    accuracy: {
      type: Number,
      default: null,
    },

    speed: {
      type: Number,
      default: null,
    },

    lastLocationUpdate: {
      type: Date,
      default: null,
    },

    status: {
      type: String,
      enum: ["Active", "Inactive", "Suspended"],
      default: "Active",
    },
    statusReason: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },
    assignmentLockVersion: {
      type: Number,
      default: 0,
      select: false,
    },
  },
  { timestamps: true }
);

vehicleSchema.index(
  { vehicleId: 1 },
  { unique: true, partialFilterExpression: { vehicleId: { $type: "string" } } }
);
vehicleSchema.pre("save", function () {
  if (!this.vehicleId) this.vehicleId = `VEH-${this._id.toString().toUpperCase()}`;
});

const Vehicle =
  mongoose.models.Vehicle ||
  mongoose.model("Vehicle", vehicleSchema);

export default Vehicle;
