
import mongoose from "mongoose";

const supportActivitySchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    authorName: { type: String, required: true, trim: true },
    authorRole: { type: String, required: true },
    message: { type: String, required: true, trim: true, maxlength: 4000 },
    visibility: { type: String, enum: ["public", "internal"], default: "public" },
  },
  { timestamps: true }
);

const supportSchema = new mongoose.Schema(
  {
    ticketId: {
      type: String,
      unique: true,
    },

    // User who created the ticket
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    userRole: {
      type: String,
      enum: ["admin", "super_admin", "operations_admin", "finance_admin", "support_staff", "client", "partner"],
      default: "admin",
    },

    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    subject: {
      type: String,
      required: true,
      trim: true,
    },

    category: {
      type: String,
      enum: [
        "Technical",
        "Payment",
        "Installation",
        "Campaign",
        "New Ad Request",
        "Damaged Cover",
        "Removed Cover",
        "GPS Issue",
        "Vehicle Maintenance",
        "Payment Query",
        "Other",
      ],
      default: "Technical",
    },

    priority: {
      type: String,
      enum: ["Low", "Medium", "High"],
      default: "Medium",
    },

    status: {
      type: String,
      enum: ["Open", "In Progress", "Resolved"],
      default: "Open",
    },

    description: {
      type: String,
      required: true,
    },
    activity: {
      type: [supportActivitySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

const Support =
  mongoose.models.Support ||
  mongoose.model("Support", supportSchema);

export default Support;
