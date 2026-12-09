import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import Notification from "../models/Notification.js";
import User from "../models/User.js";

const router = express.Router();
router.use(authMiddleware);

const getNotificationAccessFilter = (user) => ({
  $or: [
    { user: user._id },
    { user: null, role: user.role },
    { user: null, role: "" },
  ],
});

router.put("/device-token", async (req, res) => {
  try {
    const token = String(req.body.token || "").trim();
    if (!token || token.length > 4096) {
      return res.status(400).json({ success: false, message: "A valid Firebase device token is required" });
    }
    await User.findByIdAndUpdate(req.user._id, { $addToSet: { fcmTokens: token } });
    return res.status(200).json({ success: true, message: "Push notifications enabled" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/", async (req, res) => {
  try {
    const notifications = await Notification.find(
      getNotificationAccessFilter(req.user)
    ).sort({ createdAt: -1 }).limit(100);
    return res.status(200).json({ success: true, notifications });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.put("/:id/read", async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, ...getNotificationAccessFilter(req.user) },
      { read: true },
      { new: true }
    );
    if (!notification) return res.status(404).json({ success: false, message: "Notification not found" });
    return res.status(200).json({ success: true, notification });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
