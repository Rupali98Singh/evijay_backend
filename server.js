
import "dotenv/config";
import express from "express";
import cors from "cors";
import { isOriginAllowed, parseAllowedOrigins } from "./utils/corsPolicy.js";
import { validateProductionConfig } from "./utils/productionConfig.js";

import connectDB from "./config/db.js";

import authRoutes from "./routes/authRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import clientRoutes from "./routes/clientRoutes.js";
import partnerRoutes from "./routes/partnerRoutes.js";
import vehicleRoutes from "./routes/vehicleRoutes.js";
import campaignRoutes from "./routes/campaignRoutes.js";
import assignmentRoutes from "./routes/assignmentRoutes.js";
import earningRoutes from "./routes/earningRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import supportRoutes from "./routes/supportRoutes.js";
import adRequestRoutes from "./routes/adRequestRoutes.js";
import auditRoutes from "./routes/auditRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import fileRoutes from "./routes/fileRoutes.js";
import profitRoutes from "./routes/profitRoutes.js";
import qrRoutes from "./routes/qrRoutes.js";
import billingRoutes from "./routes/billingRoutes.js";
import { runAutoAccrual } from "./utils/accrual.js";

import Vehicle from "./models/Vehicle.js";
import Partner from "./models/Partner.js";
import GPSLocation from "./models/GPSLocation.js";
import {
  GPS_RETENTION_DAYS,
  getGpsStatus,
} from "./utils/gpsPolicy.js";

const app = express();
validateProductionConfig(process.env);

// Middlewares
const allowedOrigins = parseAllowedOrigins(process.env.CORS_ORIGINS);
app.use(cors({
  origin: (origin, callback) => {
    callback(
      null,
      isOriginAllowed(
        origin,
        allowedOrigins,
        process.env.NODE_ENV === "production"
      )
    );
  },
}));
app.use(express.json());

// Database Connection
connectDB();

// Home Route
app.get("/", (req, res) => {
  res.send("eVijay Ads Backend is Running!");
});

app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    service: "eVijay Ads API",
    status: "running",
  });
});

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/clients", clientRoutes);
app.use("/api/partners", partnerRoutes);
app.use("/api/vehicles", vehicleRoutes);
app.use("/api/campaigns", campaignRoutes);
app.use("/api/assignments", assignmentRoutes);
app.use("/api/earnings", earningRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/support", supportRoutes);
app.use("/api/ad-requests", adRequestRoutes);
app.use("/api/audit", auditRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/files", fileRoutes);
app.use("/api/profit", profitRoutes);
app.use("/api/qr", qrRoutes);
app.use("/api/billing", billingRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found",
  });
});

app.use((error, req, res, next) => {
  console.error("Unhandled API error:", error);
  res.status(error.status || 500).json({
    success: false,
    message: error.message || "Internal server error",
  });
});

// AUTOMATIC GPS STATUS CHECK
const checkGPSStatus = async () => {
  try {
    const vehicles = await Vehicle.find();

    const currentTime = Date.now();

    for (const vehicle of vehicles) {
      const newGPSStatus = getGpsStatus(
        vehicle.lastLocationUpdate,
        currentTime
      );
      const newGPS = newGPSStatus === "Online" ? "Online" : "Offline";

      if (
        vehicle.gpsStatus !== newGPSStatus ||
        vehicle.gps !== newGPS
      ) {
        vehicle.gpsStatus = newGPSStatus;
        vehicle.gps = newGPS;
        await vehicle.save();
      }

      const partner = await Partner.findOne({
        vehicle: vehicle.vehicleNumber,
      });

      if (partner && partner.gps !== newGPS) {
        partner.gps = newGPS;
        await partner.save();
      }
    }

    console.log("Automatic GPS status check completed");
  } catch (error) {
    console.error("GPS status check error:", error.message);
  }
};

const cleanExpiredGpsLocations = async () => {
  try {
    const cutoff = new Date(
      Date.now() - GPS_RETENTION_DAYS * 24 * 60 * 60 * 1000
    );
    const result = await GPSLocation.deleteMany({
      recordedAt: { $lt: cutoff },
    });
    if (result.deletedCount) {
      console.log(
        `Removed ${result.deletedCount} GPS records older than ${GPS_RETENTION_DAYS} days`
      );
    }
  } catch (error) {
    console.error("GPS retention cleanup error:", error.message);
  }
};

// Recalculate status every minute; the stale threshold is configurable.
setInterval(checkGPSStatus, 60 * 1000);
setInterval(cleanExpiredGpsLocations, 6 * 60 * 60 * 1000);
setTimeout(cleanExpiredGpsLocations, 60 * 1000);

// AUTOMATIC PARTNER EARNING ACCRUAL (Phase 3): keeps the ledger current without manual clicks.
if (process.env.AUTO_ACCRUAL_ENABLED !== "false") {
  const accrueNow = async () => {
    try {
      const result = await runAutoAccrual();
      if (result.changed) console.log(`Auto accrual updated ${result.changed} earning row(s)`);
    } catch (error) {
      console.error("Auto accrual error:", error.message);
    }
  };
  setInterval(accrueNow, 6 * 60 * 60 * 1000);
  setTimeout(accrueNow, 2 * 60 * 1000);
}

// Server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
