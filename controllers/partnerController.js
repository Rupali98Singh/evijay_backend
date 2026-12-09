
import Partner from "../models/Partner.js";
import { getGpsStatus } from "../utils/gpsPolicy.js";
import Vehicle from "../models/Vehicle.js";
import User from "../models/User.js";
import bcrypt from "bcryptjs";
import Assignment from "../models/Assignment.js";
import Earning from "../models/Earning.js";
import Support from "../models/Support.js";
import AdRequest from "../models/AdRequest.js";
import PayoutBatch from "../models/PayoutBatch.js";
import GPSLocation from "../models/GPSLocation.js";
import { addAuditLog } from "../utils/audit.js";
import { getAssignmentActiveDays } from "../utils/assignmentActivity.js";

// ADD PARTNER WITH LOGIN ACCOUNT
export const addPartner = async (req, res) => {
  let createdUser = null;

  try {
    const {
      name,
      email,
      password,
      phone,
      vehicle,
      city,
      operatingZone,
      bankAccountName,
      bankAccountNumber,
      ifscCode,
      upiId,
    } = req.body;

    if (!name || !email || !password || !phone || !vehicle || !city) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters",
      });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email already registered",
      });
    }

    const normalizedVehicle = vehicle.trim().toUpperCase();

    const existingPartner = await Partner.findOne({
      $or: [{ phone }, { vehicle: normalizedVehicle }],
    });

    if (existingPartner) {
      return res.status(409).json({
        success: false,
        message: "Phone number or vehicle number already exists",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    createdUser = await User.create({
      name,
      email: normalizedEmail,
      password: hashedPassword,
      phone,
      role: "partner",
      status: "inactive",
    });

    const partner = await Partner.create({
      name,
      email: normalizedEmail,
      user: createdUser._id,
      phone,
      vehicle: normalizedVehicle,
      city,
      status: "Pending",
      operatingZone,
      bankAccountName,
      bankAccountNumber,
      ifscCode,
      upiId,
    });

    return res.status(201).json({
      success: true,
      message: "Partner created successfully. Waiting for admin approval.",
      partner,
    });
  } catch (error) {
    if (createdUser) {
      await User.findByIdAndDelete(createdUser._id).catch(() => {});
    }

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// PUBLIC SELF-REGISTRATION FOR PARTNERS (PDF 5.1)
export const registerPartnerPublic = async (req, res) => {
  let createdUser = null;
  let createdVehicle = null;
  try {
    const {
      name,
      email,
      password,
      phone,
      vehicle,
      city,
      operatingZone,
      bankAccountName,
      bankAccountNumber,
      ifscCode,
      upiId,
    } = req.body;

    if (!name || !email || !password || !phone || !vehicle || !city) {
      return res.status(400).json({
        success: false,
        message: "Name, email, password, phone, vehicle number and city are required",
      });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedPhone = String(phone).trim();
    const normalizedVehicle = String(vehicle).trim().toUpperCase();
    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters",
      });
    }
    if (await User.findOne({ email: normalizedEmail })) {
      return res.status(409).json({
        success: false,
        message: "Email already registered",
      });
    }
    if (
      await Partner.findOne({
        $or: [{ phone: normalizedPhone }, { vehicle: normalizedVehicle }],
      })
    ) {
      return res.status(409).json({
        success: false,
        message: "Phone number or vehicle number already exists",
      });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);
    createdUser = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      password: hashedPassword,
      phone: normalizedPhone,
      role: "partner",
      status: "inactive",
    });

    const partner = await Partner.create({
      name: String(name).trim(),
      email: normalizedEmail,
      user: createdUser._id,
      phone: normalizedPhone,
      vehicle: normalizedVehicle,
      city: String(city).trim(),
      status: "Pending",
      operatingZone: String(operatingZone || "").trim(),
      bankAccountName: String(bankAccountName || "").trim(),
      bankAccountNumber: String(bankAccountNumber || "").trim(),
      ifscCode: String(ifscCode || "").trim().toUpperCase(),
      upiId: String(upiId || "").trim(),
    });

    const existingVehicle = await Vehicle.findOne({ vehicleNumber: normalizedVehicle });
    if (!existingVehicle) {
      createdVehicle = await Vehicle.create({
        vehicleNumber: normalizedVehicle,
        vehicleType: "E-Rickshaw",
        partnerName: partner.name,
        partnerPhone: partner.phone,
        city: partner.city,
        status: "Inactive",
      });
    }

    return res.status(201).json({
      success: true,
      message: "Registration submitted! Your account is pending admin approval.",
      partner: {
        _id: partner._id,
        partnerId: partner.partnerId,
        name: partner.name,
        vehicle: partner.vehicle,
        status: partner.status,
      },
    });
  } catch (error) {
    if (createdVehicle) {
      await Vehicle.findByIdAndDelete(createdVehicle._id).catch(() => {});
    }
    if (createdUser) {
      await User.findByIdAndDelete(createdUser._id).catch(() => {});
    }
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET ALL PARTNERS
export const getPartners = async (req, res) => {
  try {
    const financeView = req.user.role === "finance_admin";
    const partnerQuery = financeView
      ? Partner.find({}, "_id partnerId name vehicle city status")
      : Partner.find();
    if (["admin", "super_admin"].includes(req.user.role)) {
      partnerQuery.populate("identityDocuments", "originalName storedName mimeType");
    }
    const [partners, earnings, assignments, vehicles] = await Promise.all([
      partnerQuery.sort({ createdAt: -1 }),
      Earning.find({ status: { $ne: "Voided" } }).lean(),
      Assignment.find().select("vehicleNumber campaignName status startDate endDate partnerDailyRate statusHistory").lean(),
      Vehicle.find().select("vehicleNumber gpsStatus lastLocationUpdate status").lean(),
    ]);

    const vehicleByNum = new Map(
      vehicles.map((v) => [String(v.vehicleNumber || "").trim().toUpperCase(), v])
    );

    const enriched = partners.map((partnerDoc) => {
      const p = partnerDoc.toObject();
      const vNum = String(p.vehicle || "").trim().toUpperCase();
      const partnerEarnings = earnings.filter(
        (e) =>
          String(e.partnerId || "") === String(p._id) ||
          (!e.partnerId && String(e.vehicle || "").trim().toUpperCase() === vNum)
      );
      const paidAmount = partnerEarnings
        .filter((e) => e.status === "Paid")
        .reduce((sum, e) => sum + Number(e.amount || 0), 0);
      const pendingAmount = partnerEarnings
        .filter((e) => e.status === "Pending")
        .reduce((sum, e) => sum + Number(e.amount || 0), 0);
      const totalEarned = paidAmount + pendingAmount;

      const partnerAssignments = assignments.filter(
        (a) => String(a.vehicleNumber || "").trim().toUpperCase() === vNum
      );
      const activeAssignment = partnerAssignments.find((a) => a.status === "Active") || null;
      const veh = vehicleByNum.get(vNum);

      return {
        ...p,
        earnings: totalEarned,
        paidAmount,
        pendingAmount,
        assignmentsCount: partnerAssignments.length,
        activeCampaign: activeAssignment?.campaignName || null,
        gpsStatus: veh ? getGpsStatus(veh.lastLocationUpdate) : "Unavailable",
      };
    });

    return res.status(200).json({
      success: true,
      total: enriched.length,
      partners: enriched,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET PARTNER FULL HISTORY (PDF 3.4: assignments, GPS, earnings, payouts, support)
export const getPartnerHistory = async (req, res) => {
  try {
    const partner = await Partner.findById(req.params.id).lean();
    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner not found" });
    }

    const vNum = String(partner.vehicle || "").trim().toUpperCase();
    const isFinance = req.user.role === "finance_admin";

    const [vehicle, assignments, earnings, payoutBatches, supportTickets, adRequests] =
      await Promise.all([
        Vehicle.findOne({ vehicleNumber: vNum }).lean(),
        Assignment.find({ vehicleNumber: vNum }).sort({ startDate: -1, createdAt: -1 }).lean(),
        Earning.find({
          $or: [
            { partnerId: partner._id },
            { partnerId: null, vehicle: vNum },
          ],
        })
          .sort({ createdAt: -1 })
          .lean(),
        PayoutBatch.find({ partnerId: partner._id })
          .sort({ paidAt: -1, createdAt: -1 })
          .lean(),
        !isFinance && partner.user
          ? Support.find({ user: partner.user }).sort({ createdAt: -1 }).lean()
          : [],
        !isFinance
          ? AdRequest.find({ partner: partner._id }).sort({ createdAt: -1 }).lean()
          : [],
      ]);

    const gpsHistory =
      !isFinance && vehicle
        ? await GPSLocation.find({ vehicle: vehicle._id })
            .sort({ recordedAt: -1 })
            .limit(30)
            .lean()
        : [];

    const assignmentsWithDays = assignments.map((a) => ({
      ...a,
      activeDays: getAssignmentActiveDays(a),
    }));

    const nonVoided = earnings.filter((e) => e.status !== "Voided");
    const totalEarned = nonVoided.reduce((s, e) => s + Number(e.amount || 0), 0);
    const paidAmount = nonVoided
      .filter((e) => e.status === "Paid")
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    const pendingAmount = nonVoided
      .filter((e) => e.status === "Pending")
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    const totalActiveDays = nonVoided.reduce((s, e) => s + Number(e.activeDays || 0), 0);

    return res.status(200).json({
      success: true,
      partner: isFinance
        ? {
            _id: partner._id,
            partnerId: partner.partnerId,
            name: partner.name,
            vehicle: partner.vehicle,
            city: partner.city,
            status: partner.status,
            bankAccountName: partner.bankAccountName,
            upiId: partner.upiId,
          }
        : partner,
      vehicle: vehicle
        ? { ...vehicle, gpsStatus: getGpsStatus(vehicle.lastLocationUpdate) }
        : null,
      summary: {
        totalEarned,
        paidAmount,
        pendingAmount,
        totalActiveDays,
        totalAssignments: assignments.length,
        totalPayoutBatches: payoutBatches.length,
        totalTickets: supportTickets.length,
      },
      assignments: assignmentsWithDays,
      earnings,
      payoutBatches,
      supportTickets,
      adRequests,
      gpsHistory,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET LOGGED-IN PARTNER PROFILE
export const getMyPartnerProfile = async (req, res) => {
  try {
    const partner = await Partner.findOne({ user: req.user._id });

    if (!partner) {
      return res.status(404).json({
        success: false,
        message: "Partner profile not found",
      });
    }

    const vehicle = await Vehicle.findOne({
      vehicleNumber: partner.vehicle,
    });
    if (vehicle) {
      vehicle.gpsStatus = getGpsStatus(vehicle.lastLocationUpdate);
    }

    return res.status(200).json({
      success: true,
      message: "Partner profile fetched successfully",
      partner,
      vehicle,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const recordGpsConsent = async (req, res) => {
  try {
    if (typeof req.body.accepted !== "boolean") {
      return res.status(400).json({ success: false, message: "GPS consent choice is required" });
    }
    const partner = await Partner.findOne({ user: req.user._id });
    if (!partner) return res.status(404).json({ success: false, message: "Partner profile not found" });
    const before = {
      acceptedAt: partner.gpsConsentAt,
      version: partner.gpsConsentVersion,
    };
    partner.gpsConsentAt = req.body.accepted ? new Date() : null;
    partner.gpsConsentVersion = req.body.accepted ? "gps-location-v1" : "";
    await partner.save();
    await addAuditLog({
      req,
      action: req.body.accepted ? "partner.gps_consent_accepted" : "partner.gps_consent_withdrawn",
      entityType: "partner",
      entityId: partner._id,
      before,
      after: { acceptedAt: partner.gpsConsentAt, version: partner.gpsConsentVersion },
    });
    return res.status(200).json({
      success: true,
      accepted: Boolean(partner.gpsConsentAt),
      acceptedAt: partner.gpsConsentAt,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// UPDATE PARTNER
export const updatePartner = async (req, res) => {
  try {
    const {
      name,
      phone,
      vehicle,
      city,
      status,
      statusReason,
      operatingZone,
      bankAccountName,
      bankAccountNumber,
      ifscCode,
      upiId,
    } = req.body;

    const partner = await Partner.findById(req.params.id);

    if (!partner) {
      return res.status(404).json({
        success: false,
        message: "Partner not found",
      });
    }

    if (
      status !== undefined &&
      !["Active", "Pending", "Suspended"].includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Status must be Active, Pending or Suspended",
      });
    }
    if (status === "Suspended" && !String(statusReason || "").trim()) {
      return res.status(400).json({
        success: false,
        message: "A suspension reason is required",
      });
    }
    if (status === "Suspended") {
      const liveAssignment = await Assignment.findOne({
        vehicleNumber: partner.vehicle,
        status: { $in: ["Active", "Paused"] },
      }).select("_id");
      if (liveAssignment) {
        return res.status(409).json({
          success: false,
          message: "Stop or complete the partner's assignment before suspension",
        });
      }
    }
    if (String(statusReason || "").trim().length > 500) {
      return res.status(400).json({
        success: false,
        message: "Suspension reason cannot exceed 500 characters",
      });
    }

    if (phone && phone !== partner.phone) {
      const existingPhone = await Partner.findOne({
        phone,
        _id: { $ne: partner._id },
      });

      if (existingPhone) {
        return res.status(409).json({
          success: false,
          message: "Phone number already exists",
        });
      }
    }

    const normalizedVehicle = vehicle?.trim().toUpperCase();

    if (vehicle && normalizedVehicle !== partner.vehicle) {
      const existingVehicle = await Partner.findOne({
        vehicle: normalizedVehicle,
        _id: { $ne: partner._id },
      });

      if (existingVehicle) {
        return res.status(409).json({
          success: false,
          message: "Vehicle number already exists",
        });
      }
    }

    const previousStatus = partner.status;
    if (name !== undefined) partner.name = name;
    if (phone !== undefined) partner.phone = phone;
    if (vehicle !== undefined) partner.vehicle = normalizedVehicle;
    if (city !== undefined) partner.city = city;
    if (status !== undefined) {
      partner.status = status;
      partner.statusReason =
        status === "Suspended" ? String(statusReason).trim() : "";
    }
    if (operatingZone !== undefined) partner.operatingZone = operatingZone;
    if (bankAccountName !== undefined) partner.bankAccountName = bankAccountName;
    if (bankAccountNumber !== undefined) partner.bankAccountNumber = bankAccountNumber;
    if (ifscCode !== undefined) partner.ifscCode = ifscCode;
    if (upiId !== undefined) partner.upiId = upiId;

    await partner.save();
    if (status !== undefined && status !== previousStatus) {
      await addAuditLog({
        req,
        action: "partner.status_changed",
        entityType: "partner",
        entityId: partner._id,
        before: { status: previousStatus },
        after: { status, statusReason: partner.statusReason },
        reason: partner.statusReason,
      });
    }

    // Sync partner login account status
    if (partner.user) {
      const userUpdate = {
        name: partner.name,
        phone: partner.phone,
      };

      if (status !== undefined) {
        userUpdate.status = status === "Active" ? "active" : "inactive";
      }

      await User.findByIdAndUpdate(partner.user, userUpdate);
    }

    // Ensure vehicle record exists / activates when partner is approved
    if (status === "Active") {
      const existingVeh = await Vehicle.findOne({ vehicleNumber: partner.vehicle });
      if (existingVeh && existingVeh.status === "Inactive") {
        existingVeh.status = "Active";
        await existingVeh.save();
      } else if (!existingVeh) {
        await Vehicle.create({
          vehicleNumber: partner.vehicle,
          vehicleType: "E-Rickshaw",
          partnerName: partner.name,
          partnerPhone: partner.phone,
          city: partner.city,
          status: "Active",
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: "Partner updated successfully",
      partner,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// DELETE PARTNER
export const deletePartner = async (req, res) => {
  try {
    const partner = await Partner.findById(req.params.id);

    if (!partner) {
      return res.status(404).json({
        success: false,
        message: "Partner not found",
      });
    }

    const [assignmentCount, earningCount, supportCount] = await Promise.all([
      Assignment.countDocuments({ vehicleNumber: partner.vehicle }),
      Earning.countDocuments({ partnerId: partner._id }),
      partner.user ? Support.countDocuments({ user: partner.user }) : 0,
    ]);
    if (assignmentCount || earningCount || supportCount) {
      return res.status(409).json({
        success: false,
        message:
          "Partners with operational or earning history cannot be deleted. Suspend the partner with a reason instead.",
      });
    }

    if (partner.user) {
      await User.findByIdAndUpdate(partner.user, {
        status: "inactive",
      });
    }

    await Partner.findByIdAndDelete(req.params.id);

    return res.status(200).json({
      success: true,
      message: "Partner deleted and login account deactivated",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
