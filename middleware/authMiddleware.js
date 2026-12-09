
import jwt from "jsonwebtoken";
import User from "../models/User.js";

const authMiddleware = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Access denied. Token required",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.tokenType === "refresh") {
      return res.status(401).json({
        success: false,
        message: "Refresh tokens cannot access protected resources",
      });
    }

    const user = await User.findById(decoded.id).select("-password");

    if (
      !user ||
      user.status !== "active" ||
      Number(decoded.tokenVersion || 0) !== Number(user.tokenVersion || 0)
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid or inactive user",
      });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
};

export default authMiddleware;
