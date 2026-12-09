
import User from "../models/User.js";
import Client from "../models/Client.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { deliverOtp } from "../utils/otpDelivery.js";
import { addAuditLog } from "../utils/audit.js";

// REGISTER API
export const register = async (req, res) => {
  try {
    const { name, email, password, phone } = req.body;

    if (!name || !email || !password || !phone) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters",
      });
    }

    const existingUser = await User.findOne({ email });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email already registered",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const client = await Client.findOne({ email: email.trim().toLowerCase() });

    const user = await User.create({
      name,
      email,
      password: hashedPassword,
      phone,
      role: "client",
      clientId: client?._id || null,
      clientRole: "owner",
    });

    return res.status(201).json({
      success: true,
      message: "Registration successful",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        profileImage: user.profileImage || "",
        role: user.role,
        clientId: user.clientId || null,
        clientRole: user.clientRole || null,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getMyProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("-password -otpHash -otpExpiresAt");
    if (!user) return res.status(404).json({ success: false, message: "Profile not found" });
    return res.status(200).json({
      success: true,
      profile: user,
      adminTwoFactorAvailable: process.env.ADMIN_2FA_ENABLED === "true",
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const updateMyProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ success: false, message: "Profile not found" });

    const {
      name,
      email,
      phone,
      profileImage,
      currentPassword,
      newPassword,
    } = req.body;
    if (name !== undefined) user.name = String(name).trim();
    if (phone !== undefined) user.phone = String(phone).trim();
    if (profileImage !== undefined) user.profileImage = String(profileImage).trim();

    const normalizedEmail = email === undefined
      ? user.email
      : String(email).trim().toLowerCase();
    const emailChanged = normalizedEmail !== user.email.toLowerCase();
    if (email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: "Enter a valid email address" });
    }
    if (emailChanged && user.role !== "client") {
      return res.status(403).json({ success: false, message: "Only client users can change their login email here" });
    }
    if (emailChanged) {
      const existingEmail = await User.findOne({
        email: normalizedEmail,
        _id: { $ne: user._id },
      }).select("_id");
      if (existingEmail) {
        return res.status(409).json({ success: false, message: "This email address is already in use" });
      }
    }

    const passwordChangeRequested = newPassword !== undefined ||
      (currentPassword !== undefined && !emailChanged);
    if (emailChanged || passwordChangeRequested) {
      if (!currentPassword) {
        return res.status(400).json({
          success: false,
          message: emailChanged
            ? "Current password is required to change your email"
            : "Current password is required",
        });
      }
      const isPasswordCorrect = await bcrypt.compare(String(currentPassword), user.password);
      if (!isPasswordCorrect) {
        return res.status(400).json({ success: false, message: "Current password is incorrect" });
      }
    }

    if (passwordChangeRequested) {
      if (!newPassword) {
        return res.status(400).json({ success: false, message: "New password is required" });
      }
      if (String(newPassword).length < 6) {
        return res.status(400).json({ success: false, message: "New password must be at least 6 characters" });
      }
      user.password = await bcrypt.hash(String(newPassword), 10);
    }
    if (emailChanged) user.email = normalizedEmail;
    if (emailChanged || passwordChangeRequested) {
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }

    await user.save();

    if (user.role === "partner") {
      const Partner = (await import("../models/Partner.js")).default;
      await Partner.findOneAndUpdate(
        { user: user._id },
        { name: user.name, phone: user.phone, profileImage: user.profileImage }
      );
    }
    if (user.role === "client" && user.clientId) {
      await Client.findByIdAndUpdate(user.clientId, {
        name: user.name,
        phone: user.phone,
        logo: user.profileImage,
      });
    }

    const profile = await User.findById(user._id).select("-password -otpHash -otpExpiresAt");
    const tokens = createTokenPair(user);
    return res.status(200).json({ success: true, message: "Profile updated successfully", profile, ...tokens });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "This email address is already in use" });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
};

const hashOtp = (otp) =>
  crypto.createHash("sha256").update(String(otp)).digest("hex");

const safeUserPayload = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  profileImage: user.profileImage || "",
  role: user.role,
  clientId: user.clientId || null,
  clientRole: user.clientRole || null,
});

const createTokenPair = (user, sessionStartedAt = Math.floor(Date.now() / 1000)) => {
  const claims = {
    id: user._id,
    role: user.role,
    tokenVersion: user.tokenVersion || 0,
    sessionStartedAt,
  };
  return {
    token: jwt.sign(
      { ...claims, tokenType: "access" },
      process.env.JWT_SECRET,
      { expiresIn: "15m" }
    ),
    refreshToken: jwt.sign(
      { ...claims, tokenType: "refresh" },
      process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET,
      { expiresIn: "7d" }
    ),
  };
};

export const requestOtp = async (req, res) => {
  try {
    const identifier = String(req.body.phone || req.body.email || "").trim();
    if (!identifier) {
      return res.status(400).json({ success: false, message: "Phone or email is required" });
    }

    const user = await User.findOne({
      $or: [{ phone: identifier }, { email: identifier.toLowerCase() }],
    }).select("+otpHash +otpExpiresAt +otpRequestedAt +otpAttempts +otpPurpose");

    if (!user) {
      return res.status(404).json({ success: false, message: "Account not found" });
    }
    if (user.status !== "active") {
      return res.status(403).json({ success: false, message: "Your account is inactive" });
    }
    if (
      user.adminTwoFactorEnabled &&
      ["admin", "super_admin", "operations_admin", "finance_admin", "support_staff"].includes(user.role)
    ) {
      return res.status(403).json({
        success: false,
        message: "Use password login to complete the required admin two-factor check",
      });
    }
    if (user.otpRequestedAt && Date.now() - user.otpRequestedAt.getTime() < 60 * 1000) {
      return res.status(429).json({ success: false, message: "Please wait before requesting another OTP" });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    await deliverOtp({
      user,
      otp,
      purpose: "login",
      channel: identifier.includes("@") ? "email" : "sms",
    });
    user.otpHash = hashOtp(otp);
    user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    user.otpRequestedAt = new Date();
    user.otpAttempts = 0;
    user.otpPurpose = "login";
    await user.save();

    return res.status(200).json({
      success: true,
      message: "OTP sent",
    });
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

export const verifyOtp = async (req, res) => {
  try {
    const identifier = String(req.body.phone || req.body.email || "").trim();
    const otp = String(req.body.otp || "").trim();
    if (!identifier || !otp) {
      return res.status(400).json({ success: false, message: "Identifier and OTP are required" });
    }

    const user = await User.findOne({
      $or: [{ phone: identifier }, { email: identifier.toLowerCase() }],
    }).select("+otpHash +otpExpiresAt +otpAttempts +otpPurpose");

    const validAdminTwoFactor =
      user?.otpPurpose === "admin_2fa" &&
      user.adminTwoFactorEnabled &&
      process.env.ADMIN_2FA_ENABLED === "true" &&
      ["admin", "super_admin", "operations_admin", "finance_admin", "support_staff"].includes(user.role);
    if (
      !user ||
      !user.otpHash ||
      !user.otpExpiresAt ||
      (user.otpPurpose !== "login" && !validAdminTwoFactor) ||
      user.status !== "active" ||
      user.otpExpiresAt < new Date() ||
      user.otpHash !== hashOtp(otp)
    ) {
      if (user?.otpHash) {
        user.otpAttempts += 1;
        if (user.otpAttempts >= 5) {
          user.otpHash = null;
          user.otpExpiresAt = null;
          user.otpPurpose = null;
          user.otpAttempts = 0;
        }
        await user.save();
      }
      return res.status(401).json({ success: false, message: "Invalid or expired OTP" });
    }

    user.otpHash = null;
    user.otpExpiresAt = null;
    user.otpPurpose = null;
    user.otpAttempts = 0;
    await user.save();

    const tokens = createTokenPair(user);
    return res.status(200).json({
      success: true,
      message: "Login successful",
      ...tokens,
      user: safeUserPayload(user),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const requestPasswordReset = async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!email) return res.status(400).json({ success: false, message: "Email is required" });
    const user = await User.findOne({ email }).select("+otpHash +otpExpiresAt +otpRequestedAt +otpPurpose");
    if (!user) {
      return res.status(200).json({ success: true, message: "If the account exists, reset instructions were sent" });
    }
    if (user.otpRequestedAt && Date.now() - user.otpRequestedAt.getTime() < 60 * 1000) {
      return res.status(429).json({ success: false, message: "Please wait before requesting another OTP" });
    }
    const otp = String(crypto.randomInt(100000, 1000000));
    await deliverOtp({ user, otp, purpose: "password reset", channel: "email" });
    user.otpHash = hashOtp(otp);
    user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    user.otpRequestedAt = new Date();
    user.otpAttempts = 0;
    user.otpPurpose = "password_reset";
    await user.save();
    return res.status(200).json({
      success: true,
      message: "Password reset OTP sent",
    });
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

export const resetPassword = async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const otp = String(req.body.otp || "").trim();
    const password = String(req.body.password || "");
    if (!email || !otp || !password) {
      return res.status(400).json({ success: false, message: "Email, OTP and password are required" });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, message: "Password must be at least 6 characters" });
    }
    const user = await User.findOne({ email }).select("+otpHash +otpExpiresAt +otpAttempts +otpPurpose");
    if (
      !user ||
      !user.otpHash ||
      !user.otpExpiresAt ||
      user.otpPurpose !== "password_reset" ||
      user.status !== "active" ||
      user.otpExpiresAt < new Date() ||
      user.otpHash !== hashOtp(otp)
    ) {
      if (user?.otpHash) {
        user.otpAttempts += 1;
        if (user.otpAttempts >= 5) {
          user.otpHash = null;
          user.otpExpiresAt = null;
          user.otpPurpose = null;
          user.otpAttempts = 0;
        }
        await user.save();
      }
      return res.status(401).json({ success: false, message: "Invalid or expired reset OTP" });
    }
    user.password = await bcrypt.hash(password, 10);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.otpHash = null;
    user.otpExpiresAt = null;
    user.otpPurpose = null;
    user.otpAttempts = 0;
    await user.save();
    return res.status(200).json({ success: true, message: "Password reset successfully" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// LOGIN API
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const user = await User.findOne({ email })
      .select("+otpHash +otpExpiresAt +otpRequestedAt +otpAttempts +otpPurpose");

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    if (user.status !== "active") {
      return res.status(403).json({
        success: false,
        message: "Your account is inactive",
      });
    }

    const isPasswordCorrect = await bcrypt.compare(
      password,
      user.password
    );

    if (!isPasswordCorrect) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    if (
      user.adminTwoFactorEnabled &&
      ["admin", "super_admin", "operations_admin", "finance_admin", "support_staff"].includes(user.role)
    ) {
      if (process.env.ADMIN_2FA_ENABLED !== "true") {
        return res.status(503).json({
          success: false,
          message: "Admin two-factor login is enabled for this account but not configured on the server",
        });
      }
      if (!user.email) {
        return res.status(400).json({ success: false, message: "An email address is required for admin two-factor login" });
      }
      if (user.otpRequestedAt && Date.now() - user.otpRequestedAt.getTime() < 60 * 1000) {
        return res.status(429).json({ success: false, message: "Please wait before requesting another OTP" });
      }
      const otp = String(crypto.randomInt(100000, 1000000));
      await deliverOtp({ user, otp, purpose: "admin login verification", channel: "email" });
      user.otpHash = hashOtp(otp);
      user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
      user.otpRequestedAt = new Date();
      user.otpAttempts = 0;
      user.otpPurpose = "admin_2fa";
      await user.save();
      return res.status(200).json({
        success: true,
        requiresTwoFactor: true,
        message: "Verification code sent to your registered email",
      });
    }

    const tokens = createTokenPair(user);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      ...tokens,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        profileImage: user.profileImage || "",
        clientId: user.clientId || null,
        clientRole: user.clientRole || null,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const logout = async (req, res) => {
  try {
    await User.findByIdAndUpdate(req.user._id, { $inc: { tokenVersion: 1 } });
    await addAuditLog({
      req,
      action: "auth.sessions_revoked",
      entityType: "user",
      entityId: req.user._id,
      after: { scope: "all_sessions" },
    });
    return res.status(200).json({ success: true, message: "All sessions have been revoked" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const revokeUserSessions = async (req, res) => {
  try {
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { $inc: { tokenVersion: 1 } },
      { new: true, select: "_id role" }
    );
    if (!user) return res.status(404).json({ success: false, message: "User not found" });
    await addAuditLog({
      req,
      action: "auth.sessions_revoked",
      entityType: "user",
      entityId: user._id,
      after: { scope: "all_sessions", targetRole: user.role },
    });
    return res.status(200).json({ success: true, message: "User sessions have been revoked" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const updateAdminTwoFactor = async (req, res) => {
  try {
    const adminRoles = ["admin", "super_admin", "operations_admin", "finance_admin", "support_staff"];
    if (!adminRoles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "Admin account required" });
    }
    if (process.env.ADMIN_2FA_ENABLED !== "true") {
      return res.status(503).json({ success: false, message: "Admin two-factor login is not enabled on this server" });
    }
    if (typeof req.body.enabled !== "boolean" || !req.body.currentPassword) {
      return res.status(400).json({ success: false, message: "Enabled state and current password are required" });
    }
    const user = await User.findById(req.user._id);
    if (!user || !(await bcrypt.compare(String(req.body.currentPassword), user.password))) {
      return res.status(401).json({ success: false, message: "Current password is incorrect" });
    }
    if (req.body.enabled && !user.email) {
      return res.status(400).json({ success: false, message: "An email address is required for two-factor login" });
    }
    const consoleOtpEnabled =
      process.env.OTP_DELIVERY_MODE === "console" &&
      process.env.NODE_ENV !== "production";
    const smtpConfigured = Boolean(
      process.env.SMTP_HOST &&
      process.env.SMTP_PORT &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS &&
      process.env.SMTP_FROM
    );
    if (req.body.enabled && !consoleOtpEnabled && !smtpConfigured) {
      return res.status(503).json({
        success: false,
        message: "Configure email OTP delivery before enabling admin two-factor login",
      });
    }

    user.adminTwoFactorEnabled = req.body.enabled;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    if (!req.body.enabled) {
      user.otpHash = null;
      user.otpExpiresAt = null;
      user.otpPurpose = null;
      user.otpAttempts = 0;
    }
    await user.save();
    await addAuditLog({
      req,
      action: req.body.enabled ? "auth.admin_2fa_enabled" : "auth.admin_2fa_disabled",
      entityType: "user",
      entityId: user._id,
      after: { enabled: user.adminTwoFactorEnabled },
    });
    const tokens = createTokenPair(user);
    return res.status(200).json({
      success: true,
      message: `Admin two-factor login ${user.adminTwoFactorEnabled ? "enabled" : "disabled"}`,
      enabled: user.adminTwoFactorEnabled,
      ...tokens,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const refreshSession = async (req, res) => {
  try {
    const refreshToken = String(req.body.refreshToken || "");
    if (!refreshToken) {
      return res.status(400).json({ success: false, message: "Refresh token is required" });
    }

    const decoded = jwt.verify(
      refreshToken,
      process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET
    );
    if (
      decoded.tokenType !== "refresh" ||
      !Number.isFinite(Number(decoded.sessionStartedAt)) ||
      Date.now() - Number(decoded.sessionStartedAt) * 1000 > 30 * 24 * 60 * 60 * 1000
    ) {
      return res.status(401).json({ success: false, message: "Refresh session expired; please sign in again" });
    }
    const user = await User.findById(decoded.id);
    if (
      !user ||
      user.status !== "active" ||
      Number(decoded.tokenVersion || 0) !== Number(user.tokenVersion || 0)
    ) {
      return res.status(401).json({ success: false, message: "Session revoked; please sign in again" });
    }

    return res.status(200).json({
      success: true,
      ...createTokenPair(user, Number(decoded.sessionStartedAt)),
    });
  } catch (error) {
    if (["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"].includes(error.name)) {
      return res.status(401).json({ success: false, message: "Invalid or expired refresh token" });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
};
