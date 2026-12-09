
import express from "express";
import {
  login,
  requestOtp,
  verifyOtp,
  requestPasswordReset,
  resetPassword,
  getMyProfile,
  updateMyProfile,
  logout,
  revokeUserSessions,
  updateAdminTwoFactor,
  refreshSession,
} from "../controllers/authController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";
import {
  createAdminUser,
  getAdminUsers,
  updateAdminUserStatus,
} from "../controllers/adminUserController.js";

const router = express.Router();

router.post("/login", login);
router.post("/refresh", refreshSession);
router.post("/otp/request", requestOtp);
router.post("/otp/verify", verifyOtp);
router.post("/password/reset-request", requestPasswordReset);
router.post("/password/reset", resetPassword);
router.get("/profile", authMiddleware, getMyProfile);
router.put("/profile", authMiddleware, updateMyProfile);
router.post("/logout", authMiddleware, logout);
router.post("/users/:id/sessions/revoke", authMiddleware, roleMiddleware("admin"), revokeUserSessions);
router.put("/admin/2fa", authMiddleware, updateAdminTwoFactor);
router.get("/admin/users", authMiddleware, roleMiddleware("admin"), getAdminUsers);
router.post("/admin/users", authMiddleware, roleMiddleware("admin"), createAdminUser);
router.put("/admin/users/:id/status", authMiddleware, roleMiddleware("admin"), updateAdminUserStatus);

export default router;
