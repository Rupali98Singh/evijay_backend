
import express from "express";

import {
  addVehicle,
  getVehicles,
  updateVehicle,
  updateVehicleLocation,
  deleteVehicle,
  getVehicleLocationHistory,
} from "../controllers/vehicleController.js";

import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

const router = express.Router();

// All routes require login
router.use(authMiddleware);

// ADMIN ROUTES
router.post(
  "/",
  roleMiddleware("admin"),
  addVehicle
);

router.get(
  "/",
  roleMiddleware("admin"),
  getVehicles
);

router.put(
  "/:id",
  roleMiddleware("admin"),
  updateVehicle
);

router.delete(
  "/:id",
  roleMiddleware("admin"),
  deleteVehicle
);

router.get(
  "/:id/location-history",
  roleMiddleware("admin", "partner"),
  getVehicleLocationHistory
);

// GPS LOCATION UPDATE
// Admin and Partner can access this route.
// Controller must verify partner ownership.
router.put(
  "/:id/location",
  roleMiddleware("admin", "partner"),
  updateVehicleLocation
);

export default router;
