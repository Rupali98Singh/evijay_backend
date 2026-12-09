
import Vehicle from "../models/Vehicle.js";
import Partner from "../models/Partner.js";
import GPSLocation from "../models/GPSLocation.js";
import Assignment from "../models/Assignment.js";
import { addAuditLog } from "../utils/audit.js";
import { getGpsStatus } from "../utils/gpsPolicy.js";
import { getAssignmentActiveIntervals } from "../utils/assignmentActivity.js";

const parseGpsDate = (value, endOfDay = false) => {
  if (!value) return null;
  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? new Date(`${text}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`)
    : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
};

// ADD VEHICLE
export const addVehicle = async (req, res) => {
  try {
    const {
      vehicleNumber,
      vehicleType,
      partnerName,
      partnerPhone,
      city,
    } = req.body;

    if (!vehicleNumber || !partnerName || !partnerPhone || !city) {
      return res.status(400).json({
        success: false,
        message: "All required fields are mandatory",
      });
    }

    const existingVehicle = await Vehicle.findOne({
      vehicleNumber: vehicleNumber.toUpperCase(),
    });

    if (existingVehicle) {
      return res.status(409).json({
        success: false,
        message: "Vehicle number already exists",
      });
    }

    const vehicle = await Vehicle.create({
      vehicleNumber,
      vehicleType,
      partnerName,
      partnerPhone,
      city,
    });

    res.status(201).json({
      success: true,
      message: "Vehicle added successfully",
      vehicle,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET ALL VEHICLES
export const getVehicles = async (req, res) => {
  try {
    const financeView = req.user.role === "finance_admin";
    const vehicleQuery = financeView
      ? Vehicle.find({}, "_id vehicleNumber vehicleType city status")
      : Vehicle.find();
    const vehicles = await vehicleQuery.sort({ createdAt: -1 });
    const currentVehicles = vehicles.map((vehicle) => ({
      ...vehicle.toObject(),
      vehicleId: vehicle.vehicleId || `VEH-${vehicle._id.toString().toUpperCase()}`,
      gpsStatus: getGpsStatus(vehicle.lastLocationUpdate),
    }));

    res.status(200).json({
      success: true,
      total: vehicles.length,
      vehicles: currentVehicles,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// UPDATE VEHICLE
export const updateVehicle = async (req, res) => {
  try {
    const vehicle = await Vehicle.findById(req.params.id);

    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: "Vehicle not found",
      });
    }
    if (
      req.body.status !== undefined &&
      !["Active", "Inactive", "Suspended"].includes(req.body.status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Status must be Active, Inactive or Suspended",
      });
    }
    if (
      req.body.status === "Suspended" &&
      !String(req.body.statusReason || "").trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "A suspension reason is required",
      });
    }
    if (
      ["Inactive", "Suspended"].includes(req.body.status) &&
      vehicle.status === "Active"
    ) {
      const liveAssignment = await Assignment.findOne({
        vehicle: vehicle._id,
        status: { $in: ["Active", "Paused"] },
      }).select("_id");
      if (liveAssignment) {
        return res.status(409).json({
          success: false,
          message: "Stop or complete the vehicle's assignment before deactivation",
        });
      }
    }

    const previousStatus = vehicle.status;
    const allowedFields = [
      "vehicleNumber",
      "vehicleType",
      "partnerName",
      "partnerPhone",
      "city",
      "status",
      "gps",
    ];

    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        vehicle[field] = req.body[field];
      }
    });
    if (req.body.status !== undefined) {
      vehicle.statusReason =
        req.body.status === "Suspended"
          ? String(req.body.statusReason).trim()
          : "";
    }

    await vehicle.save();
    if (req.body.status !== undefined && req.body.status !== previousStatus) {
      await addAuditLog({
        req,
        action: "vehicle.status_changed",
        entityType: "vehicle",
        entityId: vehicle._id,
        before: { status: previousStatus },
        after: { status: vehicle.status, statusReason: vehicle.statusReason },
        reason: vehicle.statusReason,
      });
    }

    res.status(200).json({
      success: true,
      message: "Vehicle updated successfully",
      vehicle,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// UPDATE VEHICLE GPS LOCATION
export const updateVehicleLocation = async (req, res) => {
  try {
    const { latitude, longitude, accuracy, speed } = req.body;

    if (
      latitude === undefined ||
      longitude === undefined ||
      !Number.isFinite(Number(latitude)) ||
      !Number.isFinite(Number(longitude)) ||
      Number(latitude) < -90 ||
      Number(latitude) > 90 ||
      Number(longitude) < -180 ||
      Number(longitude) > 180
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid latitude and longitude are required",
      });
    }
    if (
      (accuracy != null &&
        (!Number.isFinite(Number(accuracy)) || Number(accuracy) < 0)) ||
      (speed != null &&
        (!Number.isFinite(Number(speed)) || Number(speed) < 0))
    ) {
      return res.status(400).json({
        success: false,
        message: "Accuracy and speed must be valid non-negative numbers",
      });
    }

    const vehicle = await Vehicle.findById(req.params.id);

    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: "Vehicle not found",
      });
    }
    if (vehicle.status !== "Active") {
      return res.status(403).json({
        success: false,
        message: "Location updates are disabled for inactive or suspended vehicles",
      });
    }

    let partner = null;

    // FIND AND VERIFY PARTNER
    if (req.user?.role === "partner") {
      partner = await Partner.findOne({
        user: req.user._id,
      });

      if (!partner) {
        return res.status(404).json({
          success: false,
          message: "Partner account not found",
        });
      }
      if (partner.status !== "Active") {
        return res.status(403).json({
          success: false,
          message: "Only active partners can update vehicle location",
        });
      }
      if (!partner.gpsConsentAt || partner.gpsConsentVersion !== "gps-location-v1") {
        return res.status(403).json({
          success: false,
          message: "Accept the location privacy notice before sharing GPS",
        });
      }

      if (
        partner.vehicle.trim().toUpperCase() !==
        vehicle.vehicleNumber.trim().toUpperCase()
      ) {
        return res.status(403).json({
          success: false,
          message: "You cannot update another partner's vehicle location",
        });
      }
      const locationTime = new Date();
      const utcDayStart = new Date(Date.UTC(
        locationTime.getUTCFullYear(),
        locationTime.getUTCMonth(),
        locationTime.getUTCDate()
      ));
      const activeAssignment = await Assignment.findOne({
        vehicle: vehicle._id,
        status: "Active",
        startDate: { $lte: locationTime },
        endDate: { $gte: utcDayStart },
      });
      if (
        !activeAssignment ||
        getAssignmentActiveIntervals(
          activeAssignment,
          locationTime,
          locationTime
        ).length === 0
      ) {
        return res.status(409).json({
          success: false,
          message: "GPS sharing is only available during an active ad assignment",
        });
      }
    } else if (
      ["admin", "super_admin", "operations_admin"].includes(req.user?.role)
    ) {
      partner = await Partner.findOne({
        vehicle: vehicle.vehicleNumber,
      });
    } else {
      return res.status(403).json({
        success: false,
        message: "Access denied",
      });
    }

    // UPDATE VEHICLE GPS
    vehicle.latitude = Number(latitude);
    vehicle.longitude = Number(longitude);

    vehicle.accuracy =
      accuracy != null && Number.isFinite(Number(accuracy))
        ? Number(accuracy)
        : null;

    vehicle.speed =
      speed != null && Number.isFinite(Number(speed))
        ? Number(speed)
        : null;

    const recordedAt = new Date();
    vehicle.lastLocationUpdate = recordedAt;
    vehicle.gpsStatus = getGpsStatus(recordedAt);
    vehicle.gps = "Online";

    await vehicle.save();
    await GPSLocation.create({
      vehicle: vehicle._id,
      vehicleNumber: vehicle.vehicleNumber,
      latitude: Number(latitude),
      longitude: Number(longitude),
      accuracy:
        accuracy != null && Number.isFinite(Number(accuracy))
          ? Number(accuracy)
          : null,
      speed:
        speed != null && Number.isFinite(Number(speed))
          ? Number(speed)
          : null,
      source: req.user.role === "partner" ? "partner" : "admin",
      recordedAt,
    });

    // UPDATE PARTNER GPS
    if (partner) {
      partner.gps = "Online";
      await partner.save();
    }

    return res.status(200).json({
      success: true,
      message: "Vehicle and Partner GPS updated successfully",
      vehicle,
      partner,
    });
  } catch (error) {
    console.error("GPS Update Error:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET VEHICLE GPS HISTORY
export const getVehicleLocationHistory = async (req, res) => {
  try {
    const vehicle = await Vehicle.findById(req.params.id);
    if (!vehicle) {
      return res.status(404).json({ success: false, message: "Vehicle not found" });
    }

    const from = req.query.from
      ? parseGpsDate(req.query.from)
      : new Date(Date.now() - 24 * 60 * 60 * 1000);
    const to = req.query.to ? parseGpsDate(req.query.to, true) : new Date();
    if (!from || !to || from > to) {
      return res.status(400).json({ success: false, message: "Invalid date range" });
    }

    let locationFilter = {
      vehicle: vehicle._id,
      recordedAt: { $gte: from, $lte: to },
    };
    if (req.user.role === "partner") {
      const partner = await Partner.findOne({ user: req.user._id });
      if (
        !partner ||
        partner.status !== "Active" ||
        partner.vehicle.trim().toUpperCase() !== vehicle.vehicleNumber.trim().toUpperCase()
      ) {
        return res.status(403).json({ success: false, message: "Access denied" });
      }
      const fromDayStart = new Date(Date.UTC(
        from.getUTCFullYear(),
        from.getUTCMonth(),
        from.getUTCDate()
      ));
      const assignments = await Assignment.find({
        vehicle: vehicle._id,
        startDate: { $lte: to },
        endDate: { $gte: fromDayStart },
      }).select("startDate endDate status statusHistory");
      const activeWindows = assignments.flatMap((assignment) =>
        getAssignmentActiveIntervals(assignment, from, to)
      );
      locationFilter = {
        vehicle: vehicle._id,
        $or: activeWindows.map((window) => ({
          recordedAt: { $gte: window.from, $lt: window.toExclusive },
        })),
      };
      if (activeWindows.length === 0) {
        return res.status(200).json({
          success: true,
          vehicle: {
            id: vehicle._id,
            vehicleNumber: vehicle.vehicleNumber,
            gpsStatus: getGpsStatus(vehicle.lastLocationUpdate),
            lastLocationUpdate: vehicle.lastLocationUpdate,
          },
          locations: [],
        });
      }
    }

    const foundLocations = await GPSLocation.find(locationFilter)
      .sort({ recordedAt: -1 })
      .limit(5001);
    const hasMore = foundLocations.length > 5000;
    const locations = (hasMore ? foundLocations.slice(0, 5000) : foundLocations)
      .reverse();

    return res.status(200).json({
      success: true,
      vehicle: {
        id: vehicle._id,
        vehicleNumber: vehicle.vehicleNumber,
        gpsStatus: getGpsStatus(vehicle.lastLocationUpdate),
        lastLocationUpdate: vehicle.lastLocationUpdate,
      },
      locations,
      hasMore,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// DELETE VEHICLE
export const deleteVehicle = async (req, res) => {
  try {
    const vehicle = await Vehicle.findById(req.params.id);

    if (!vehicle) {
      return res.status(404).json({
        success: false,
        message: "Vehicle not found",
      });
    }

    const [assignmentCount, locationCount, partner] = await Promise.all([
      Assignment.countDocuments({ vehicle: vehicle._id }),
      GPSLocation.countDocuments({ vehicle: vehicle._id }),
      Partner.findOne({ vehicle: vehicle.vehicleNumber }).select("_id"),
    ]);
    if (assignmentCount || locationCount || partner) {
      return res.status(409).json({
        success: false,
        message:
          "Vehicles with operational history cannot be deleted. Suspend or deactivate the vehicle instead.",
      });
    }

    await vehicle.deleteOne();
    res.status(200).json({
      success: true,
      message: "Vehicle deleted successfully",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
