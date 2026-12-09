import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
  role: { type: String, default: "" },
  title: { type: String, required: true, trim: true },
  message: { type: String, required: true, trim: true },
  type: { type: String, enum: ["info", "success", "warning", "payment", "assignment", "support"], default: "info" },
  read: { type: Boolean, default: false },
  link: { type: String, default: "" },
}, { timestamps: true });

const Notification =
  mongoose.models.Notification || mongoose.model("Notification", notificationSchema);

export default Notification;
