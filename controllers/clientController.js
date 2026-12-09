
import Client from "../models/Client.js";
import User from "../models/User.js";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import Campaign from "../models/Campaign.js";
import Assignment from "../models/Assignment.js";
import Vehicle from "../models/Vehicle.js";
import Partner from "../models/Partner.js";
import Payment from "../models/Payment.js";
import GPSLocation from "../models/GPSLocation.js";
import {
  GPS_STALE_AFTER_MINUTES,
  getGpsStatus,
} from "../utils/gpsPolicy.js";
import {
  getAssignmentActiveIntervals,
  getAssignmentActiveDays,
  getAssignmentEndOfDay,
} from "../utils/assignmentActivity.js";
import { calculateClientBillingSummary } from "../utils/clientBilling.js";
import { calculateRouteMetrics } from "../utils/geoAnalytics.js";
import CampaignRequest from "../models/CampaignRequest.js";
import { createNotificationSafely } from "../utils/notify.js";

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);

const maskVehicleNumber = (value) => {
  const number = String(value || "").replace(/\s/g, "");
  if (!number) return "N/A";
  if (number.length <= 4) {
    return `${"*".repeat(Math.max(0, number.length - 2))}${number.slice(-2)}`;
  }
  return `${number.slice(0, 2)}${"*".repeat(number.length - 4)}${number.slice(-2)}`;
};

export const serializeClientVehicle = (
  vehicle,
  operatingZone = "",
  assignment = null
) => {
  if (!vehicle) return null;
  const lastLocationUpdate = vehicle.lastLocationUpdate
    ? new Date(vehicle.lastLocationUpdate)
    : null;
  const assignmentStart = assignment
    ? new Date(assignment.startDate)
    : null;
  const assignmentEnd = assignment
    ? getAssignmentEndOfDay(assignment.endDate)
    : null;
  const hasPermittedLocationTime =
    lastLocationUpdate &&
    assignmentStart &&
    assignmentEnd &&
    lastLocationUpdate >= assignmentStart &&
    lastLocationUpdate <= assignmentEnd &&
    getAssignmentActiveIntervals(
      assignment,
      lastLocationUpdate,
      lastLocationUpdate
    ).length > 0;

  return {
    _id: vehicle._id,
    vehicleId: vehicle.vehicleId || `VEH-${vehicle._id.toString().toUpperCase()}`,
    vehicleNumber: maskVehicleNumber(vehicle.vehicleNumber),
    vehicleType: vehicle.vehicleType,
    city: vehicle.city,
    operatingZone,
    status: vehicle.status,
    gpsStatus: hasPermittedLocationTime
      ? getGpsStatus(lastLocationUpdate)
      : "Unavailable",
    lastLocationUpdate: hasPermittedLocationTime ? lastLocationUpdate : null,
  };
};

const serializeClientAssignment = (assignment) => ({
  _id: assignment._id,
  campaignName: assignment.campaignName,
  creativeFile: assignment.creativeFile?.storedName
    ? {
        storedName: assignment.creativeFile.storedName,
        originalName: assignment.creativeFile.originalName,
        mimeType: assignment.creativeFile.mimeType,
      }
    : null,
  startDate: assignment.startDate,
  endDate: assignment.endDate,
  status: assignment.status,
  verificationStatus: assignment.verificationStatus || "Not Submitted",
  activeDays: getAssignmentActiveDays(assignment),
  statusHistory: (assignment.statusHistory || []).map((item) => ({
    status: item.status,
    changedAt: item.changedAt,
  })),
});

const parseRouteDate = (value, endOfDay = false) => {
  if (!value) return null;
  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? new Date(`${text}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`)
    : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
};

const getClientCampaignFilter = async (client) => {
  const names = [client.name, client.companyName].filter(Boolean);
  const sameNameClient = await Client.findOne({
    _id: { $ne: client._id },
    $or: [{ name: { $in: names } }, { companyName: { $in: names } }],
  }).select("_id");

  if (sameNameClient) return { clientId: client._id };
  return {
    $or: [
      { clientId: client._id },
      { clientId: null, clientName: { $in: names } },
    ],
  };
};

const getClientPaymentFilter = async (client) => {
  const names = [client.name, client.companyName].filter(Boolean);
  const sameNameClient = await Client.findOne({
    _id: { $ne: client._id },
    $or: [{ name: { $in: names } }, { companyName: { $in: names } }],
  }).select("_id");

  if (sameNameClient) return { clientId: client._id };
  return {
    $or: [
      { clientId: client._id },
      { clientId: null, client: { $in: names } },
    ],
  };
};

// ADD CLIENT
export const addClient = async (req, res) => {
  try {
    const { name, companyName, email, phone, address, billingAddress, gstin, password, logo } = req.body;

    if (!name || !companyName || !email || !phone) {
      return res.status(400).json({
        success: false,
        message: "Required fields are missing",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!password || String(password).length < 8) {
      return res.status(400).json({ success: false, message: "Client login password must be at least 8 characters" });
    }

    const existingClient = await Client.findOne({
      email: normalizedEmail,
    });

    if (existingClient) {
      return res.status(409).json({
        success: false,
        message: "Client email already exists",
      });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser && (existingUser.role !== "client" || existingUser.clientId)) {
      return res.status(409).json({ success: false, message: "Email is already linked to another account" });
    }

    const client = await Client.create({
      name,
      companyName,
      email: normalizedEmail,
      phone,
      address: billingAddress || address,
      billingAddress: billingAddress || address,
      gstin,
      logo,
      status: "active",
    });

    try {
      if (existingUser) {
        existingUser.clientId = client._id;
        existingUser.name = name;
        existingUser.phone = phone;
        existingUser.password = await bcrypt.hash(String(password), 10);
        existingUser.clientRole = "owner";
        existingUser.status = "active";
        await existingUser.save();
      } else {
        await User.create({
          name,
          email: normalizedEmail,
          password: await bcrypt.hash(String(password), 10),
          phone,
          role: "client",
          status: "active",
          clientId: client._id,
          clientRole: "owner",
        });
      }
    } catch (error) {
      await Client.findByIdAndDelete(client._id);
      throw error;
    }

    return res.status(201).json({
      success: true,
      message: "Client added successfully",
      client,
      loginEmail: normalizedEmail,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// GET ALL CLIENTS
export const getClients = async (req, res) => {
  try {
    const financeView = req.user.role === "finance_admin";
    const clientQuery = financeView
      ? Client.find({}, "_id name companyName")
      : Client.find();
    const clients = await clientQuery.sort({ createdAt: -1 });
    if (financeView) {
      return res.status(200).json({
        success: true,
        total: clients.length,
        clients,
      });
    }

    const clientsWithCampaignCounts = await Promise.all(
      clients.map(async (client) => ({
        ...client.toObject(),
        campaignCount: await Campaign.countDocuments(
          await getClientCampaignFilter(client)
        ),
      }))
    );

    return res.status(200).json({
      success: true,
      total: clients.length,
      clients: clientsWithCampaignCounts,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

// UPDATE CLIENT
export const updateClient = async (req, res) => {
  try {
    const { status, name, companyName, email, phone, address, billingAddress, gstin, logo } = req.body;

    if (
      status !== undefined &&
      !["active", "inactive"].includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Status must be active or inactive",
      });
    }

    const updateData = {};

    if (name !== undefined) updateData.name = name;
    if (companyName !== undefined) updateData.companyName = companyName;
    if (email !== undefined) updateData.email = email.trim().toLowerCase();
    if (phone !== undefined) updateData.phone = phone;
    if (address !== undefined) updateData.address = address;
    if (billingAddress !== undefined) {
      updateData.billingAddress = billingAddress;
      updateData.address = billingAddress;
    }
    if (gstin !== undefined) updateData.gstin = String(gstin).trim().toUpperCase();
    if (logo !== undefined) updateData.logo = String(logo).trim();
    if (status !== undefined) updateData.status = status;

    const existingClient = await Client.findById(req.params.id);
    if (!existingClient) {
      return res.status(404).json({
        success: false,
        message: "Client not found",
      });
    }

    const primaryUser = await User.findOne({
      clientId: existingClient._id,
      role: "client",
      email: existingClient.email,
    });
    if (updateData.email && updateData.email !== existingClient.email) {
      const emailOwner = await User.findOne({ email: updateData.email });
      if (emailOwner && String(emailOwner._id) !== String(primaryUser?._id)) {
        return res.status(409).json({ success: false, message: "Email is already registered" });
      }
    }

    Object.assign(existingClient, updateData);
    const client = await existingClient.save();
    if (primaryUser) {
      if (updateData.name !== undefined) primaryUser.name = updateData.name;
      if (updateData.email !== undefined) primaryUser.email = updateData.email;
      if (updateData.phone !== undefined) primaryUser.phone = updateData.phone;
      await primaryUser.save();
    }
    if (updateData.status !== undefined) {
      await User.updateMany(
        { clientId: client._id, role: "client" },
        { $set: { status: updateData.status } }
      );
    }

    return res.status(200).json({
      success: true,
      message: "Client updated successfully",
      client,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getClientUsers = async (req, res) => {
  try {
    const users = await User.find({ clientId: req.params.id })
      .select("-password")
      .sort({ createdAt: -1 });
    return res.status(200).json({ success: true, users });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const addClientUser = async (req, res) => {
  try {
    const { name, email, phone, password, clientRole } = req.body;
    if (!name || !email || !phone || !password) {
      return res.status(400).json({ success: false, message: "Name, email, phone and password are required" });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ success: false, message: "Password must be at least 8 characters" });
    }
    if (!["owner", "campaign_manager", "viewer"].includes(clientRole || "viewer")) {
      return res.status(400).json({ success: false, message: "Invalid client role" });
    }
    const client = await Client.findById(req.params.id);
    if (!client) return res.status(404).json({ success: false, message: "Client not found" });
    const normalizedEmail = email.trim().toLowerCase();
    if (await User.findOne({ email: normalizedEmail })) {
      return res.status(409).json({ success: false, message: "Email already registered" });
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({
      name,
      email: normalizedEmail,
      phone,
      password: hashedPassword,
      role: "client",
      status: client.status === "active" ? "active" : "inactive",
      clientId: client._id,
      clientRole: clientRole || "viewer",
    });
    const safeUser = user.toObject();
    delete safeUser.password;
    return res.status(201).json({ success: true, message: "Client user created", user: safeUser });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const resetClientUserPassword = async (req, res) => {
  try {
    const client = await Client.findById(req.params.id);
    if (!client) return res.status(404).json({ success: false, message: "Client not found" });
    if (client.status !== "active") {
      return res.status(409).json({ success: false, message: "Activate the client before resetting login access" });
    }
    const user = await User.findOne({
      _id: req.params.userId,
      clientId: client._id,
      role: "client",
    });
    if (!user) return res.status(404).json({ success: false, message: "Client login user not found" });
    if (user.status !== "active") {
      return res.status(409).json({ success: false, message: "This client login is inactive" });
    }

    const temporaryPassword = `Client@${crypto.randomBytes(6).toString("hex")}`;
    user.password = await bcrypt.hash(temporaryPassword, 10);
    await user.save();
    return res.status(200).json({
      success: true,
      message: "Temporary password created. Share it securely with the client.",
      user: { id: user._id, email: user.email },
      temporaryPassword,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// DELETE CLIENT
export const deleteClient = async (req, res) => {
  try {
    const client = await Client.findById(req.params.id);

    if (!client) {
      return res.status(404).json({
        success: false,
        message: "Client not found",
      });
    }
    const [campaignCount, paymentCount, userCount] = await Promise.all([
      Campaign.countDocuments(await getClientCampaignFilter(client)),
      Payment.countDocuments(await getClientPaymentFilter(client)),
      User.countDocuments({ clientId: client._id }),
    ]);
    if (campaignCount || paymentCount || userCount) {
      return res.status(409).json({
        success: false,
        message:
          "Clients with login, campaign or billing history cannot be deleted. Deactivate the client instead.",
      });
    }

    await client.deleteOne();

    return res.status(200).json({
      success: true,
      message: "Client deleted successfully",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const getCurrentClient = async (user) => {
  if (user.clientId) {
    const client = await Client.findById(user.clientId);
    if (client) return client;
  }
  return Client.findOne({ email: user.email.toLowerCase().trim() });
};

export const getClientDashboard = async (req, res) => {
  try {
    const client = await getCurrentClient(req.user);
    if (!client) return res.status(404).json({ success: false, message: "Client account not found" });

    const campaignQuery = await getClientCampaignFilter(client);
    const campaigns = await Campaign.find(campaignQuery)
      .populate("creativeFiles", "originalName storedName mimeType")
      .sort({ startDate: -1 });
    const campaignIds = campaigns.map((item) => item._id);
    const assignments = await Assignment.find({ campaign: { $in: campaignIds } }).populate("vehicle");
    const vehicleIds = [...new Set(assignments.map((item) => String(item.vehicle?._id)).filter(Boolean))];
    const vehicles = await Vehicle.find({ _id: { $in: vehicleIds } });
    const assignmentByVehicle = new Map();
    assignments.forEach((assignment) => {
      const vehicleId = String(assignment.vehicle?._id || "");
      const current = assignmentByVehicle.get(vehicleId);
      if (
        vehicleId &&
        (!current ||
          new Date(assignment.startDate) > new Date(current.startDate))
      ) {
        assignmentByVehicle.set(vehicleId, assignment);
      }
    });
    const clientVehicles = vehicles.map((vehicle) =>
      serializeClientVehicle(
        vehicle,
        "",
        assignmentByVehicle.get(String(vehicle._id))
      )
    );
    const payments = await Payment.find(
      await getClientPaymentFilter(client)
    ).sort({ date: -1 });
    const monthlyPayments = Array.from({ length: 6 }, (_, index) => {
      const monthDate = new Date();
      monthDate.setDate(1);
      monthDate.setMonth(monthDate.getMonth() - 5 + index);
      return {
        period: `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, "0")}`,
        month: monthDate.toLocaleDateString("en-IN", { month: "short" }),
        amount: 0,
      };
    });
    const monthlyPaymentByPeriod = new Map(
      monthlyPayments.map((item) => [item.period, item])
    );
    payments.forEach((payment) => {
      if (payment.status !== "Paid") return;
      const date = new Date(payment.date);
      const period = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      const month = monthlyPaymentByPeriod.get(period);
      if (month) month.amount += Number(payment.amount || 0);
    });
    const campaignStatusCounts = campaigns.reduce((counts, campaign) => {
      counts[campaign.status] = (counts[campaign.status] || 0) + 1;
      return counts;
    }, {});
    const billingSummary = calculateClientBillingSummary(campaigns, payments);

    return res.status(200).json({
      success: true,
      client,
      stats: {
        totalCampaigns: campaigns.length,
        activeCampaigns: campaigns.filter((item) => item.status === "Active").length,
        assignedVehicles: vehicleIds.length,
        runningAds: assignments.filter((item) => item.status === "Active").length,
        stoppedAds: assignments.filter((item) => item.status === "Stopped").length,
        onlineVehicles: clientVehicles.filter((item) => item.gpsStatus === "Online").length,
        paidAmount: billingSummary.receivedAmount,
        outstandingBalance: billingSummary.outstandingBalance,
        pendingPayments: billingSummary.pendingPayments,
      },
      recentCampaigns: campaigns.slice(0, 5),
      recentPayments: payments.slice(0, 5),
      monthlyPayments,
      campaignStatusCounts,
      vehicles: clientVehicles,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getClientCampaigns = async (req, res) => {
  try {
    const client = await getCurrentClient(req.user);
    if (!client) return res.status(404).json({ success: false, message: "Client account not found" });
    const campaigns = await Campaign.find(
      await getClientCampaignFilter(client)
    )
      .populate("creativeFiles", "originalName storedName mimeType")
      .sort({ createdAt: -1 });
    return res.status(200).json({ success: true, client, campaigns });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getClientVehicles = async (req, res) => {
  try {
    const client = await getCurrentClient(req.user);
    if (!client) return res.status(404).json({ success: false, message: "Client account not found" });
    const campaigns = await Campaign.find(
      await getClientCampaignFilter(client)
    ).select("_id campaignName");
    const campaignIds = campaigns.map((item) => item._id);
    const assignments = await Assignment.find({ campaign: { $in: campaignIds } })
      .populate("vehicle")
      .populate("campaign", "campaignName startDate endDate")
      .populate("creativeFile", "originalName storedName mimeType");
    const vehicleNumbers = assignments
      .map((assignment) => assignment.vehicle?.vehicleNumber)
      .filter(Boolean);
    const partners = await Partner.find({ vehicle: { $in: vehicleNumbers } })
      .select("vehicle operatingZone")
      .lean();
    const operatingZoneByVehicle = new Map(
      partners.map((partner) => [partner.vehicle, partner.operatingZone])
    );
    const vehicles = assignments.map((assignment) => ({
      assignment: serializeClientAssignment(assignment),
      vehicle: serializeClientVehicle(
        assignment.vehicle,
        operatingZoneByVehicle.get(assignment.vehicle?.vehicleNumber) || "",
        assignment
      ),
    }));
    return res.status(200).json({ success: true, vehicles });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getClientVehicleDetail = async (req, res) => {
  try {
    const client = await getCurrentClient(req.user);
    if (!client) return res.status(404).json({ success: false, message: "Client account not found" });

    const campaigns = await Campaign.find(
      await getClientCampaignFilter(client)
    ).select("_id");
    const campaignIds = campaigns.map((item) => item._id);

    const assignment = await Assignment.findOne({
      _id: req.params.assignmentId,
      campaign: { $in: campaignIds },
    }).populate("vehicle").populate("campaign", "campaignName startDate endDate");
    if (assignment) {
      await assignment.populate("creativeFile", "originalName storedName mimeType");
    }

    if (!assignment) {
      return res.status(404).json({ success: false, message: "Assigned vehicle not found" });
    }

    const requestedFrom = req.query.from
      ? parseRouteDate(req.query.from)
      : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const requestedTo = req.query.to
      ? parseRouteDate(req.query.to, true)
      : new Date();
    if (!requestedFrom || !requestedTo || requestedFrom > requestedTo) {
      return res.status(400).json({ success: false, message: "Invalid date range" });
    }

    const assignmentStart = new Date(assignment.startDate);
    const assignmentEnd = getAssignmentEndOfDay(assignment.endDate);
    const from = new Date(
      Math.max(requestedFrom.getTime(), assignmentStart.getTime())
    );
    const to = new Date(
      Math.min(
        requestedTo.getTime(),
        assignmentEnd.getTime(),
        Date.now()
      )
    );
    const activeWindows = getAssignmentActiveIntervals(
      assignment,
      from,
      to
    );
    const foundRouteHistory =
      activeWindows.length > 0
        ? await GPSLocation.find({
            vehicle: assignment.vehicle._id,
            $or: activeWindows.map((window) => ({
              recordedAt: {
                $gte: window.from,
                $lt: window.toExclusive,
              },
            })),
          })
            .select("latitude longitude recordedAt")
            .sort({ recordedAt: -1 })
            .limit(5001)
        : [];
    const routeHistoryHasMore = foundRouteHistory.length > 5000;
    const routeHistory = (
      routeHistoryHasMore
        ? foundRouteHistory.slice(0, 5000)
        : foundRouteHistory
    ).reverse();

    const routeMetrics = calculateRouteMetrics(routeHistory);

    return res.status(200).json({
      success: true,
      assignment: serializeClientAssignment(assignment),
      vehicle: serializeClientVehicle(assignment.vehicle, "", assignment),
      routeWindow: { from, to },
      gpsStaleAfterMinutes: GPS_STALE_AFTER_MINUTES,
      routeHistoryHasMore,
      routeMetrics,
      lastPermittedLocation: routeHistory.length
        ? routeHistory[routeHistory.length - 1]
        : null,
      statusHistory: serializeClientAssignment(assignment).statusHistory,
      routeHistory: routeHistory.map((point) => ({
        latitude: point.latitude,
        longitude: point.longitude,
        recordedAt: point.recordedAt,
      })),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getClientBilling = async (req, res) => {
  try {
    const client = await getCurrentClient(req.user);
    if (!client) return res.status(404).json({ success: false, message: "Client account not found" });
    const campaigns = await Campaign.find(
      await getClientCampaignFilter(client)
    ).select("campaignName budget taxRate status startDate endDate createdAt");
    const payments = await Payment.find(
      await getClientPaymentFilter(client)
    ).sort({ date: -1 });
    const billingSummary = calculateClientBillingSummary(campaigns, payments);
    return res.status(200).json({
      success: true,
      client,
      campaigns,
      payments,
      billingSummary,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getClientCampaignInvoice = async (req, res) => {
  try {
    const client = await getCurrentClient(req.user);
    if (!client) return res.status(404).json({ success: false, message: "Client account not found" });
    const campaignFilter = await getClientCampaignFilter(client);
    const campaign = await Campaign.findOne({
      ...campaignFilter,
      _id: req.params.campaignId,
    });
    if (!campaign) return res.status(404).json({ success: false, message: "Campaign invoice not found" });

    const taxableAmount = Number(campaign.budget || 0);
    const taxRate = Number(campaign.taxRate || 0);
    const taxAmount = Math.round((taxableAmount * taxRate) / 100 * 100) / 100;
    const totalAmount = taxableAmount + taxAmount;
    const invoiceNumber = `CAM-${String(campaign._id).slice(-8).toUpperCase()}`;
    const supplierName = escapeHtml(process.env.BILLING_BUSINESS_NAME || "eVijay Ads");
    const supplierGstin = escapeHtml(process.env.BILLING_BUSINESS_GSTIN || "Not configured");
    const supplierAddress = escapeHtml(process.env.BILLING_BUSINESS_ADDRESS || "Not configured");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Campaign invoice ${invoiceNumber}</title>
      <style>body{font-family:Arial,sans-serif;padding:40px;color:#1b2a44;max-width:900px;margin:auto}header{display:flex;justify-content:space-between;border-bottom:2px solid #3478df;padding-bottom:20px}.brand{font-size:24px;font-weight:bold;color:#3478df}table{width:100%;border-collapse:collapse;margin-top:30px}th,td{padding:12px;border:1px solid #ddd;text-align:left}.total{text-align:right;font-size:22px;font-weight:bold;margin-top:24px}@media print{button{display:none}}</style>
      </head><body><header><div><div class="brand">${supplierName}</div><div>${supplierAddress}<br>GSTIN: ${supplierGstin}</div></div><div><b>CAMPAIGN INVOICE</b><br>Invoice: ${invoiceNumber}</div></header>
      <table><tr><th>Bill To</th><td>${escapeHtml(client.companyName || client.name)}</td></tr><tr><th>Client GSTIN</th><td>${escapeHtml(client.gstin || "—")}</td></tr><tr><th>Campaign</th><td>${escapeHtml(campaign.campaignName)}</td></tr><tr><th>Campaign Period</th><td>${new Date(campaign.startDate).toLocaleDateString("en-IN")} – ${new Date(campaign.endDate).toLocaleDateString("en-IN")}</td></tr><tr><th>Taxable Amount</th><td>₹${taxableAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td></tr><tr><th>Tax Rate</th><td>${taxRate}%</td></tr><tr><th>Tax Amount</th><td>₹${taxAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td></tr></table>
      <div class="total">Total Due: ₹${totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div><button onclick="window.print()" style="margin-top:30px;padding:10px 16px">Print / Save as PDF</button></body></html>`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.send(html);
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const getClientCampaignRequests = async (req, res) => {
  try {
    const client = await getCurrentClient(req.user);
    if (!client) return res.status(404).json({ success: false, message: "Client account not found" });
    const requests = await CampaignRequest.find({ clientId: client._id })
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({ success: true, requests });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

export const createClientCampaignRequest = async (req, res) => {
  try {
    if (req.user.clientRole === "viewer") {
      return res.status(403).json({ success: false, message: "Viewer role cannot book campaigns" });
    }
    const client = await getCurrentClient(req.user);
    if (!client) return res.status(404).json({ success: false, message: "Client account not found" });

    const {
      campaignName,
      description,
      city,
      targetAreas,
      vehiclesNeeded,
      startDate,
      endDate,
      billingModel,
      proposedBudget,
      destinationUrl,
      promoCode,
      offerTitle,
    } = req.body || {};

    if (!campaignName || !city || !vehiclesNeeded || !startDate || !endDate || !proposedBudget) {
      return res.status(400).json({
        success: false,
        message: "Campaign name, city, vehicles needed, dates, and budget are required",
      });
    }
    const s = new Date(startDate);
    const e = new Date(endDate);
    if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) {
      return res.status(400).json({ success: false, message: "Invalid campaign dates" });
    }
    if (Number(vehiclesNeeded) < 1 || Number(proposedBudget) < 1) {
      return res.status(400).json({ success: false, message: "Vehicles and budget must be positive" });
    }

    const areas = Array.isArray(targetAreas)
      ? targetAreas
      : String(targetAreas || "")
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean);

    const request = await CampaignRequest.create({
      clientId: client._id,
      clientName: client.companyName || client.name,
      requestedBy: req.user._id,
      campaignName: String(campaignName).trim(),
      description: String(description || "").trim(),
      city: String(city).trim(),
      targetAreas: areas,
      vehiclesNeeded: Math.floor(Number(vehiclesNeeded)),
      startDate: s,
      endDate: e,
      billingModel: billingModel || "Per Vehicle Per Day",
      proposedBudget: Number(proposedBudget),
      destinationUrl: String(destinationUrl || "").trim(),
      promoCode: String(promoCode || "").trim().toUpperCase(),
      offerTitle: String(offerTitle || "").trim(),
    });

    const admins = await User.find({ role: { $in: ["admin", "super_admin"] }, status: "active" }).select("_id role");
    await Promise.all(
      admins.map((adminUser) =>
        createNotificationSafely(
          {
            user: adminUser._id,
            role: adminUser.role,
            title: "New client campaign booking",
            message: `${client.companyName || client.name} requested "${request.campaignName}" (${request.vehiclesNeeded} vehicles in ${request.city}).`,
            type: "info",
            link: "/admin/campaigns",
          },
          "Client campaign request"
        )
      )
    );

    return res.status(201).json({
      success: true,
      message: "Campaign booking request submitted for admin approval",
      request,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
