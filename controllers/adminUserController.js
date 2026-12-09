import bcrypt from "bcryptjs";
import User from "../models/User.js";
import { addAuditLog } from "../utils/audit.js";

const staffRoles = ["operations_admin", "finance_admin", "support_staff"];

export const getAdminUsers = async (req, res) => {
  try {
    const users = await User.find({
      role: { $in: staffRoles },
    })
      .select("name email phone role status createdAt")
      .sort({ createdAt: -1 });
    return res.status(200).json({ success: true, users });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const createAdminUser = async (req, res) => {
  try {
    const { name, email, phone, password, role } = req.body;
    const normalizedEmail = String(email || "").trim().toLowerCase();
    if (!name || !normalizedEmail || !phone || !password || !role) {
      return res.status(400).json({ success: false, message: "Name, email, phone, password and role are required" });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "Enter a valid email address" });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ success: false, message: "Staff password must be at least 8 characters" });
    }
    if (!staffRoles.includes(role)) {
      return res.status(400).json({ success: false, message: "Choose an allowed staff role" });
    }
    if (await User.exists({ email: normalizedEmail })) {
      return res.status(409).json({ success: false, message: "Email is already registered" });
    }

    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      phone: String(phone).trim(),
      password: await bcrypt.hash(String(password), 12),
      role,
      status: "active",
    });
    await addAuditLog({
      req,
      action: "staff.user_created",
      entityType: "user",
      entityId: user._id,
      after: { email: user.email, role: user.role },
    });
    return res.status(201).json({
      success: true,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        status: user.status,
        createdAt: user.createdAt,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "Email is already registered" });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const updateAdminUserStatus = async (req, res) => {
  try {
    if (!["active", "inactive"].includes(req.body.status)) {
      return res.status(400).json({ success: false, message: "Status must be active or inactive" });
    }
    const user = await User.findOne({
      _id: req.params.id,
      role: { $in: staffRoles },
    });
    if (!user) return res.status(404).json({ success: false, message: "Staff account not found" });
    const previousStatus = user.status;
    user.status = req.body.status;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    await addAuditLog({
      req,
      action: "staff.user_status_changed",
      entityType: "user",
      entityId: user._id,
      before: { status: previousStatus },
      after: { status: user.status },
    });
    return res.status(200).json({
      success: true,
      user: { _id: user._id, status: user.status },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
