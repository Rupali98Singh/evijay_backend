
import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import roleMiddleware from "../middleware/roleMiddleware.js";

import Client from "../models/Client.js";
import Partner from "../models/Partner.js";
import Vehicle from "../models/Vehicle.js";
import Campaign from "../models/Campaign.js";
import Payment from "../models/Payment.js";
import Assignment from "../models/Assignment.js";
import Earning from "../models/Earning.js";
import Support from "../models/Support.js";
import {
  GPS_STALE_AFTER_MINUTES,
  getGpsStatus,
} from "../utils/gpsPolicy.js";
import AdRequest from "../models/AdRequest.js";
import { calculateClientBillingSummary } from "../utils/clientBilling.js";

const router = express.Router();

router.get(
  "/dashboard",
  authMiddleware,
  roleMiddleware("admin"),
  async (req, res) => {
    try {
      const today = new Date();
      const endingSoonLimit = new Date(today);
      endingSoonLimit.setDate(endingSoonLimit.getDate() + 7);

      const [
        totalClients,
        activeClients,
        inactiveClients,
        totalPartners,
        activePartners,
        pendingPartners,
        totalVehicles,
        activeVehicles,
        inactiveVehicles,
        onlineVehicles,
        offlineVehicles,
        totalCampaigns,
        activeCampaigns,
        completedCampaigns,
        recentCampaigns,
        upcomingCampaigns,
        payments,
        assignments,
        earnings,
        gpsVehicles,
        billingCampaigns,
        openSupportTickets,
      ] = await Promise.all([
        Client.countDocuments(),
        Client.countDocuments({ status: { $regex: /^active$/i } }),
        Client.countDocuments({ status: { $regex: /^inactive$/i } }),

        Partner.countDocuments(),
        Partner.countDocuments({ status: "Active" }),
        Partner.countDocuments({ status: "Pending" }),

        Vehicle.countDocuments(),
        Vehicle.countDocuments({ status: "Active" }),
        Vehicle.countDocuments({ status: "Inactive" }),
        Vehicle.countDocuments({ gps: "Online" }),
        Vehicle.countDocuments({ gps: "Offline" }),

        Campaign.countDocuments(),
        Campaign.countDocuments({ status: "Active" }),
        Campaign.countDocuments({ status: "Completed" }),

        Campaign.find()
          .sort({ createdAt: -1 })
          .limit(5)
          .lean(),

        Campaign.find({
          status: "Active",
          endDate: { $gte: today, $lte: endingSoonLimit },
        })
          .sort({ endDate: 1 })
          .limit(5)
          .lean(),

        Payment.find().lean(),
        Assignment.find().lean(),
        Earning.find().lean(),

        Vehicle.find()
          .select("gpsStatus latitude longitude accuracy speed lastLocationUpdate vehicleNumber")
          .lean(),
        Campaign.find().select("_id budget").lean(),
        Support.countDocuments({ status: { $ne: "Resolved" } }),
      ]);

      // GPS STATUS COUNTS
      let gpsOnline = 0;
      let gpsStale = 0;
      let gpsUnavailable = 0;

      gpsVehicles.forEach((vehicle) => {
        const status = getGpsStatus(vehicle.lastLocationUpdate);
        if (status === "Online") {
          gpsOnline++;
        } else if (status === "Stale") {
          gpsStale++;
        } else {
          gpsUnavailable++;
        }
      });

      // Client Payment Calculations
      const paidPayments = payments.filter(
        (payment) => payment.status === "Paid"
      );

      const pendingPayments = payments.filter(
        (payment) => payment.status === "Pending"
      );

      const receivedAmount = paidPayments.reduce(
        (total, payment) => total + Number(payment.amount || 0),
        0
      );

      const pendingAmount = pendingPayments.reduce(
        (total, payment) => total + Number(payment.amount || 0),
        0
      );
      const { outstandingBalance: clientOutstanding } =
        calculateClientBillingSummary(billingCampaigns, payments);

      // Monthly Revenue
      const currentYear = today.getFullYear();

      const monthlyRevenue = Array.from(
        { length: 12 },
        (_, index) => ({
          month: new Date(currentYear, index).toLocaleString("en-IN", {
            month: "short",
          }),
          revenue: 0,
        })
      );

      paidPayments.forEach((payment) => {
        const paymentDate = new Date(payment.date);

        if (
          !Number.isNaN(paymentDate.getTime()) &&
          paymentDate.getFullYear() === currentYear
        ) {
          monthlyRevenue[paymentDate.getMonth()].revenue +=
            Number(payment.amount || 0);
        }
      });

      // Advertisement Assignment Calculations
      const activeAds = assignments.filter(
        (assignment) => assignment.status === "Active"
      ).length;
      const stoppedAds = assignments.filter(
        (assignment) => assignment.status === "Stopped"
      ).length;

      const pendingAds = assignments.filter(
        (assignment) => assignment.status === "Pending"
      ).length;

      const vehiclesWithActiveAds = new Set(
        assignments
          .filter((assignment) => assignment.status === "Active")
          .map((assignment) => String(assignment.vehicle))
      );

      const noCurrentAd = await Vehicle.countDocuments({
        _id: { $nin: Array.from(vehiclesWithActiveAds) },
      });

      // Partner Earnings Calculations
      const pendingEarnings = earnings.filter(
        (earning) => earning.status === "Pending"
      );

      const paidEarnings = earnings.filter(
        (earning) => earning.status === "Paid"
      );

      const partnerPayable = pendingEarnings.reduce(
        (total, earning) => total + Number(earning.amount || 0),
        0
      );

      const payoutsMade = paidEarnings.reduce(
        (total, earning) => total + Number(earning.amount || 0),
        0
      );

      res.status(200).json({
        success: true,
        message: "Dashboard data fetched successfully",

        admin: {
          name: req.user.name,
          email: req.user.email,
          role: req.user.role,
        },

        stats: {
          totalClients,
          activeClients,
          inactiveClients,

          totalPartners,
          activePartners,
          pendingPartners,

          totalVehicles,
          activeVehicles,
          inactiveVehicles,
          onlineVehicles,
          offlineVehicles,

          gpsOnline,
          gpsStale,
          gpsUnavailable,
          gpsStaleAfterMinutes: GPS_STALE_AFTER_MINUTES,

          totalCampaigns,
          activeCampaigns,
          completedCampaigns,

          totalRevenue: receivedAmount,
          receivedAmount,
          pendingAmount,

          activeAds,
          pendingAds,
          stoppedAds,
          noCurrentAd,

          partnerPayable,
          payoutsMade,
          clientOutstanding,
          openSupportTickets,
        },

        monthlyRevenue,
        recentCampaigns,
        upcomingCampaigns,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error.message,
      });
    }
  }
);

// Operational alerts (PDF 3.6): everything that needs an admin's attention today.
router.get("/alerts", authMiddleware, roleMiddleware("admin"), async (req, res) => {
  try {
    const now = new Date();
    const soon = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const lastWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [
      endingSoon,
      stoppedAds,
      activeAssignments,
      oldTickets,
      highTickets,
      pendingInstalls,
      pendingPartners,
      pendingRequests,
      overdueCampaigns,
      payments,
      pendingEarnings,
    ] = await Promise.all([
      Campaign.find({ status: "Active", endDate: { $gte: now, $lte: soon } }).select("campaignName endDate").lean(),
      Assignment.countDocuments({ status: "Stopped", updatedAt: { $gte: lastWeek } }),
      Assignment.find({ status: "Active" }).select("vehicle vehicleNumber").lean(),
      Support.countDocuments({ status: { $ne: "Resolved" }, createdAt: { $lt: dayAgo } }),
      Support.countDocuments({ status: { $ne: "Resolved" }, priority: "High" }),
      Assignment.countDocuments({ verificationStatus: "Pending" }),
      Partner.countDocuments({ status: "Pending" }),
      AdRequest.countDocuments({ status: "Pending" }),
      Campaign.find({ endDate: { $lt: now }, status: { $ne: "Draft" } }).select("campaignName budget taxRate").lean(),
      Payment.find({ status: "Paid" }).select("campaignId amount status").lean(),
      Earning.find({ status: "Pending", amount: { $gt: 0 } }).select("partner amount").lean(),
    ]);

    const vehicleIds = activeAssignments.map((item) => item.vehicle);
    const vehicles = await Vehicle.find({ _id: { $in: vehicleIds } })
      .select("vehicleNumber lastLocationUpdate")
      .lean();
    const gpsProblems = vehicles.filter(
      (vehicle) => getGpsStatus(vehicle.lastLocationUpdate) !== "Online"
    );

    const overdue = overdueCampaigns
      .map((campaign) => {
        const summary = calculateClientBillingSummary(
          [campaign],
          payments.filter((p) => String(p.campaignId) === String(campaign._id))
        );
        return { name: campaign.campaignName, outstanding: summary.outstandingBalance };
      })
      .filter((item) => item.outstanding > 0);

    const pendingPartnerTotal = pendingEarnings.reduce(
      (sum, row) => sum + Number(row.amount || 0),
      0
    );
    const pendingPartnerNames = [...new Set(pendingEarnings.map((r) => r.partner).filter(Boolean))];

    const alerts = [
      gpsProblems.length && {
        id: "gps", severity: "high", count: gpsProblems.length, link: "/admin/vehicles",
        title: "Vehicles with a running ad but no fresh GPS",
        detail: gpsProblems.slice(0, 5).map((v) => v.vehicleNumber).join(", "),
      },
      highTickets && {
        id: "tickets-high", severity: "high", count: highTickets, link: "/admin/support",
        title: "High priority support tickets are open", detail: "",
      },
      overdue.length && {
        id: "overdue", severity: "high", count: overdue.length, link: "/admin/payments",
        title: "Ended campaigns with client payment still due",
        detail: overdue.slice(0, 3).map((i) => `${i.name} (₹${i.outstanding.toLocaleString("en-IN")})`).join(", "),
      },
      pendingPartnerTotal > 0 && {
        id: "partner-payouts", severity: "medium", count: pendingPartnerNames.length, link: "/admin/earnings",
        title: `Partners with pending payout (₹${pendingPartnerTotal.toLocaleString("en-IN")})`,
        detail: pendingPartnerNames.slice(0, 4).join(", "),
      },
      endingSoon.length && {
        id: "ending", severity: "medium", count: endingSoon.length, link: "/admin/campaigns",
        title: "Campaigns ending within 7 days",
        detail: endingSoon.slice(0, 3).map((c) => c.campaignName).join(", "),
      },
      stoppedAds && {
        id: "stopped", severity: "medium", count: stoppedAds, link: "/admin/assignments",
        title: "Ads stopped in the last 7 days", detail: "Replacement or new campaign may be needed",
      },
      oldTickets && {
        id: "tickets-old", severity: "medium", count: oldTickets, link: "/admin/support",
        title: "Tickets unresolved for more than 24 hours", detail: "",
      },
      pendingInstalls && {
        id: "installs", severity: "medium", count: pendingInstalls, link: "/admin/assignments",
        title: "Installation photos waiting for verification", detail: "",
      },
      pendingRequests && {
        id: "requests", severity: "low", count: pendingRequests, link: "/admin/ad-requests",
        title: "Partners waiting for an ad (I WANT AN AD)", detail: "",
      },
      pendingPartners && {
        id: "partners", severity: "low", count: pendingPartners, link: "/admin/partners",
        title: "Partner registrations waiting for approval", detail: "",
      },
    ].filter(Boolean);

    res.status(200).json({ success: true, total: alerts.length, alerts });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
