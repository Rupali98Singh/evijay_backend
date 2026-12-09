
import mongoose from "mongoose";

const partnerSchema = new mongoose.Schema(
  {
    partnerId: {
      type: String,
      unique: true,
      uppercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    profileImage: {
      type: String,
      default: "",
      trim: true,
    },
    identityDocuments: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "FileRecord",
    }],

    email: {
      type: String,
      lowercase: true,
      trim: true,
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    vehicle: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },

    city: {
      type: String,
      required: true,
      trim: true,
    },

    earnings: {
      type: Number,
      default: 0,
      min: 0,
    },

    status: {
      type: String,
      enum: ["Active", "Pending", "Suspended"],
      default: "Pending",
    },
    statusReason: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },

    gps: {
      type: String,
      enum: ["Online", "Offline"],
      default: "Offline",
    },
    gpsConsentAt: {
      type: Date,
      default: null,
    },
    gpsConsentVersion: {
      type: String,
      default: "",
      trim: true,
    },
    operatingZone: {
      type: String,
      default: "",
      trim: true,
    },
    bankAccountName: {
      type: String,
      default: "",
      trim: true,
    },
    bankAccountNumber: {
      type: String,
      default: "",
      trim: true,
    },
    ifscCode: {
      type: String,
      default: "",
      trim: true,
    },
    upiId: {
      type: String,
      default: "",
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

partnerSchema.pre("save", async function () {
  if (this.partnerId) return;
  const count = await mongoose.model("Partner").countDocuments();
  this.partnerId = `PAR-${String(count + 1).padStart(4, "0")}`;
});

const Partner =
  mongoose.models.Partner ||
  mongoose.model("Partner", partnerSchema);

export default Partner;
