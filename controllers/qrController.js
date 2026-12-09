import crypto from "crypto";
import QRCode from "qrcode";
import PDFDocument from "pdfkit";
import Campaign from "../models/Campaign.js";
import Client from "../models/Client.js";
import QrEvent from "../models/QrEvent.js";
import Assignment from "../models/Assignment.js";
import GPSLocation from "../models/GPSLocation.js";
import { buildCampaignQrReport } from "../utils/qrAnalytics.js";
import { calculateCampaignReach } from "../utils/geoAnalytics.js";
import { addAuditLog } from "../utils/audit.js";

const getClientRecord = async (user) => {
  if (user.clientId) {
    const c = await Client.findById(user.clientId);
    if (c) return c;
  }
  return Client.findOne({ email: String(user.email || "").toLowerCase().trim() });
};

const getAuthorizedCampaign = async (req, campaignId) => {
  const campaign = await Campaign.findById(campaignId);
  if (!campaign) return { status: 404, message: "Campaign not found" };
  if (req.user.role === "client") {
    const client = await getClientRecord(req.user);
    if (!client || !campaign.clientId?.equals(client._id)) {
      return { status: 403, message: "Access denied" };
    }
  }
  return { campaign };
};

const detectDeviceType = (ua = "") => {
  const s = String(ua).toLowerCase();
  if (/ipad|tablet|playbook|silk/.test(s)) return "Tablet";
  if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini/.test(s)) return "Mobile";
  if (/windows|macintosh|linux|x11/.test(s)) return "Desktop";
  return "Other";
};

const makeVisitorHash = (req, code) => {
  const ip =
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.ip ||
    "unknown";
  const ua = req.headers["user-agent"] || "unknown";
  const day = new Date().toISOString().slice(0, 10);
  return crypto
    .createHash("sha256")
    .update(`${code}|${ip}|${ua}|${day}`)
    .digest("hex")
    .slice(0, 24);
};

const getPublicBaseUrl = (req) => {
  const configured = (process.env.PUBLIC_APP_URL || process.env.CORS_ORIGINS || "")
    .split(",")[0]
    .trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/$/, "");
  }
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "http";
  const host = req.get("host");
  return `${proto}://${host}`;
};

const buildQrTargetUrl = (req, qrCode, vehicleNumber = "") => {
  const base = getPublicBaseUrl(req);
  const url = new URL(`${base}/q/${encodeURIComponent(qrCode)}`);
  if (vehicleNumber) url.searchParams.set("v", vehicleNumber);
  return url.toString();
};

const ensureCampaignQrCode = async (campaign) => {
  if (campaign.qrCode) return campaign.qrCode;
  campaign.qrCode = `EVJ-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  await campaign.save();
  return campaign.qrCode;
};

// PUBLIC: Fetch campaign landing data (and optionally log scan)
export const getPublicQrCampaign = async (req, res) => {
  try {
    const code = String(req.params.code || "").trim().toUpperCase();
    const campaign = await Campaign.findOne({ qrCode: code }).lean();
    if (!campaign) {
      return res.status(404).json({ success: false, message: "QR campaign not found" });
    }

    if (req.query.track === "1") {
      await QrEvent.create({
        campaign: campaign._id,
        clientId: campaign.clientId,
        qrCode: campaign.qrCode,
        vehicleNumber: String(req.query.v || "").trim().toUpperCase(),
        eventType: "scan",
        visitorHash: makeVisitorHash(req, code),
        deviceType: detectDeviceType(req.headers["user-agent"]),
        city: campaign.city || "",
        userAgent: String(req.headers["user-agent"] || "").slice(0, 300),
      });
    }

    return res.status(200).json({
      success: true,
      campaign: {
        campaignName: campaign.campaignName,
        clientName: campaign.clientName,
        description: campaign.description,
        city: campaign.city,
        status: campaign.status,
        qrCode: campaign.qrCode,
        destinationUrl: campaign.destinationUrl || "",
        promoCode: campaign.promoCode || "",
        offerTitle: campaign.offerTitle || "",
        scanLandingMode: campaign.scanLandingMode || "landing",
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PUBLIC: Log QR scan, lead capture, coupon claim or website click
export const recordPublicQrEvent = async (req, res) => {
  try {
    const code = String(req.params.code || "").trim().toUpperCase();
    const campaign = await Campaign.findOne({ qrCode: code });
    if (!campaign) {
      return res.status(404).json({ success: false, message: "QR campaign not found" });
    }

    const {
      eventType = "scan",
      vehicleNumber = "",
      leadName = "",
      leadPhone = "",
      leadEmail = "",
      notes = "",
    } = req.body || {};

    if (!["scan", "lead", "coupon_claim", "website_click"].includes(eventType)) {
      return res.status(400).json({ success: false, message: "Invalid QR event type" });
    }

    if (eventType === "lead") {
      if (!String(leadName).trim() || !String(leadPhone).trim()) {
        return res.status(400).json({
          success: false,
          message: "Name and mobile number are required to claim this offer",
        });
      }
    }

    const event = await QrEvent.create({
      campaign: campaign._id,
      clientId: campaign.clientId,
      qrCode: campaign.qrCode,
      vehicleNumber: String(vehicleNumber || "").trim().toUpperCase(),
      eventType,
      visitorHash: makeVisitorHash(req, code),
      deviceType: detectDeviceType(req.headers["user-agent"]),
      city: campaign.city || "",
      leadName: String(leadName || "").trim(),
      leadPhone: String(leadPhone || "").trim(),
      leadEmail: String(leadEmail || "").trim().toLowerCase(),
      couponCode: campaign.promoCode || "",
      notes: String(notes || "").trim().slice(0, 500),
      userAgent: String(req.headers["user-agent"] || "").slice(0, 300),
    });

    return res.status(201).json({
      success: true,
      eventId: event._id,
      promoCode: campaign.promoCode || "",
      destinationUrl: campaign.destinationUrl || "",
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// PUBLIC: Direct HTTP redirect endpoint for instant QR -> Website opening
export const redirectQrScan = async (req, res) => {
  try {
    const code = String(req.params.code || "").trim().toUpperCase();
    const campaign = await Campaign.findOne({ qrCode: code }).lean();
    if (!campaign) {
      return res.status(404).send("QR campaign not found");
    }

    await QrEvent.create({
      campaign: campaign._id,
      clientId: campaign.clientId,
      qrCode: campaign.qrCode,
      vehicleNumber: String(req.query.v || "").trim().toUpperCase(),
      eventType: "scan",
      visitorHash: makeVisitorHash(req, code),
      deviceType: detectDeviceType(req.headers["user-agent"]),
      city: campaign.city || "",
      userAgent: String(req.headers["user-agent"] || "").slice(0, 300),
    });

    if (campaign.destinationUrl && /^https?:\/\//i.test(campaign.destinationUrl)) {
      return res.redirect(302, campaign.destinationUrl);
    }
    const landingUrl = buildQrTargetUrl(req, campaign.qrCode, String(req.query.v || "").trim());
    return res.redirect(302, landingUrl);
  } catch (error) {
    return res.status(500).send(error.message);
  }
};

// AUTH: Get QR code image (PNG or SVG) for a campaign
export const getCampaignQrImage = async (req, res) => {
  try {
    const check = await getAuthorizedCampaign(req, req.params.campaignId);
    if (check.status) {
      return res.status(check.status).json({ success: false, message: check.message });
    }
    const campaign = check.campaign;
    const qrCode = await ensureCampaignQrCode(campaign);
    const vehicle = String(req.query.v || "").trim().toUpperCase();
    const targetUrl = buildQrTargetUrl(req, qrCode, vehicle);
    const format = String(req.query.format || "png").toLowerCase();

    if (format === "svg") {
      const svg = await QRCode.toString(targetUrl, { type: "svg", margin: 2, width: 360 });
      res.setHeader("Content-Type", "image/svg+xml");
      return res.send(svg);
    }

    const pngBuffer = await QRCode.toBuffer(targetUrl, {
      type: "png",
      width: 480,
      margin: 2,
      color: { dark: "#0f172a", light: "#ffffff" },
    });
    res.setHeader("Content-Type", "image/png");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="qr-${qrCode}${vehicle ? `-${vehicle}` : ""}.png"`
    );
    return res.send(pngBuffer);
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// AUTH: Download printable Stepney Cover QR Poster PDF
export const getCampaignQrPosterPdf = async (req, res) => {
  try {
    const check = await getAuthorizedCampaign(req, req.params.campaignId);
    if (check.status) {
      return res.status(check.status).json({ success: false, message: check.message });
    }
    const campaign = check.campaign;
    const qrCode = await ensureCampaignQrCode(campaign);
    const vehicle = String(req.query.v || "").trim().toUpperCase();
    const targetUrl = buildQrTargetUrl(req, qrCode, vehicle);
    const qrBuffer = await QRCode.toBuffer(targetUrl, {
      type: "png",
      width: 520,
      margin: 2,
      color: { dark: "#0f172a", light: "#ffffff" },
    });

    const pdfBuffer = await new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: "A4", margin: 45 });
      const chunks = [];
      doc.on("data", (c) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      doc.rect(0, 0, doc.page.width, 130).fill("#0f172a");
      doc.fillColor("#93c5fd").font("Helvetica-Bold").fontSize(12).text("EVIJAY ADS · STEPNEY QR CAMPAIGN", 45, 34, { align: "center", width: 505 });
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(26).text(campaign.clientName, 45, 58, { align: "center", width: 505 });
      doc.fillColor("#cbd5e1").font("Helvetica").fontSize(14).text(campaign.offerTitle || campaign.campaignName, 45, 94, { align: "center", width: 505 });

      doc.image(qrBuffer, (doc.page.width - 280) / 2, 165, { width: 280 });

      doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(18).text("SCAN QR CODE FOR OFFER & DETAILS", 45, 470, { align: "center", width: 505 });
      if (campaign.promoCode) {
        doc.rect(170, 508, 255, 44).fill("#eff6ff").stroke("#3478df");
        doc.fillColor("#1d4ed8").font("Helvetica-Bold").fontSize(18).text(`USE CODE: ${campaign.promoCode}`, 170, 521, { align: "center", width: 255 });
      }
      if (campaign.destinationUrl) {
        doc.fillColor("#475569").font("Helvetica").fontSize(11).text(campaign.destinationUrl, 45, 575, { align: "center", width: 505 });
      }

      doc.fillColor("#64748b").font("Helvetica").fontSize(10).text(
        `Campaign QR ID: ${qrCode}${vehicle ? ` · Vehicle: ${vehicle}` : ""} · City: ${campaign.city || "All"}`,
        45,
        740,
        { align: "center", width: 505 }
      );
      doc.end();
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="stepney-qr-poster-${qrCode}.pdf"`
    );
    return res.send(pdfBuffer);
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// AUTH: Download printable multi-vehicle QR sticker sheet PDF (per-vehicle attribution)
export const getCampaignVehicleStickersPdf = async (req, res) => {
  try {
    const check = await getAuthorizedCampaign(req, req.params.campaignId);
    if (check.status) {
      return res.status(check.status).json({ success: false, message: check.message });
    }
    const campaign = check.campaign;
    const qrCode = await ensureCampaignQrCode(campaign);
    const assignments = await Assignment.find({ campaign: campaign._id })
      .populate("vehicle", "vehicleId vehicleNumber city")
      .lean();

    const stickers = assignments.length
      ? assignments.map((a) => ({
          label:
            req.user.role === "client"
              ? a.vehicle?.vehicleId || "Assigned Vehicle"
              : a.vehicleNumber,
          codeParam: a.vehicleNumber,
          city: a.vehicle?.city || campaign.city || "",
        }))
      : [{ label: "Master Campaign QR", codeParam: "", city: campaign.city || "" }];

    const qrBuffers = await Promise.all(
      stickers.map((s) =>
        QRCode.toBuffer(buildQrTargetUrl(req, qrCode, s.codeParam), {
          type: "png",
          width: 340,
          margin: 2,
          color: { dark: "#0f172a", light: "#ffffff" },
        })
      )
    );

    const pdfBuffer = await new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: "A4", margin: 36 });
      const chunks = [];
      doc.on("data", (c) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      const cols = 2;
      const cardW = 248;
      const cardH = 340;
      const gapX = 24;
      const gapY = 24;

      stickers.forEach((s, idx) => {
        if (idx > 0 && idx % 4 === 0) doc.addPage();
        const slot = idx % 4;
        const col = slot % cols;
        const row = Math.floor(slot / cols);
        const x = 36 + col * (cardW + gapX);
        const y = 36 + row * (cardH + gapY);

        doc.roundedRect(x, y, cardW, cardH, 12).strokeColor("#cbd5e1").lineWidth(1.2).stroke();
        doc.rect(x, y, cardW, 56).fill("#0f172a");
        doc.fillColor("#93c5fd").font("Helvetica-Bold").fontSize(8).text("EVIJAY ADS · VEHICLE QR STICKER", x + 10, y + 12, { width: cardW - 20, align: "center" });
        doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(13).text(campaign.clientName, x + 10, y + 27, { width: cardW - 20, align: "center" });

        doc.image(qrBuffers[idx], x + (cardW - 170) / 2, y + 70, { width: 170 });

        doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(12).text(campaign.offerTitle || campaign.campaignName, x + 10, y + 250, { width: cardW - 20, align: "center" });
        if (campaign.promoCode) {
          doc.fillColor("#1d4ed8").font("Helvetica-Bold").fontSize(12).text(`CODE: ${campaign.promoCode}`, x + 10, y + 282, { width: cardW - 20, align: "center" });
        }
        doc.fillColor("#475569").font("Helvetica").fontSize(9).text(
          `${s.label}${s.city ? ` · ${s.city}` : ""} · ${qrCode}`,
          x + 10,
          y + 312,
          { width: cardW - 20, align: "center" }
        );
      });

      doc.end();
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="vehicle-qr-stickers-${qrCode}.pdf"`
    );
    return res.send(pdfBuffer);
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// AUTH: Campaign-wise QR scan & ROI reports (Admin sees all, Client sees own only)
export const getQrReports = async (req, res) => {
  try {
    let filter = {};
    if (req.user.role === "client") {
      const client = await getClientRecord(req.user);
      if (!client) {
        return res.status(404).json({ success: false, message: "Client account not found" });
      }
      filter = { clientId: client._id };
    }

    const campaigns = await Campaign.find(filter).sort({ createdAt: -1 });
    for (const c of campaigns) {
      if (!c.qrCode) {
        await ensureCampaignQrCode(c);
      }
    }

    const campaignIds = campaigns.map((c) => c._id);
    const [events, assignments] = await Promise.all([
      QrEvent.find({ campaign: { $in: campaignIds } }).lean(),
      Assignment.find({ campaign: { $in: campaignIds } })
        .select("campaign vehicle vehicleNumber startDate endDate")
        .lean(),
    ]);

    const vehicleIds = [...new Set(assignments.map((a) => String(a.vehicle)).filter(Boolean))];
    const gpsPoints = vehicleIds.length
      ? await GPSLocation.find({ vehicle: { $in: vehicleIds } })
          .select("vehicle recordedAt latitude longitude")
          .sort({ recordedAt: 1 })
          .limit(20000)
          .lean()
      : [];

    const gpsByVehicle = new Map();
    gpsPoints.forEach((pt) => {
      const k = String(pt.vehicle);
      if (!gpsByVehicle.has(k)) gpsByVehicle.set(k, []);
      gpsByVehicle.get(k).push(pt);
    });

    const eventsByCampaign = new Map();
    events.forEach((e) => {
      const key = String(e.campaign);
      if (!eventsByCampaign.has(key)) eventsByCampaign.set(key, []);
      eventsByCampaign.get(key).push(e);
    });

    const assignmentsByCampaign = new Map();
    assignments.forEach((a) => {
      const key = String(a.campaign);
      if (!assignmentsByCampaign.has(key)) assignmentsByCampaign.set(key, []);
      assignmentsByCampaign.get(key).push(a);
    });

    const reports = campaigns.map((campaign) => {
      const cObj = campaign.toObject();
      const cAssignments = assignmentsByCampaign.get(String(campaign._id)) || [];
      const pointsByVehicle = cAssignments.map((a) => {
        const startMs = new Date(a.startDate).getTime();
        const endMs = new Date(a.endDate).getTime() + 86400000;
        return (gpsByVehicle.get(String(a.vehicle)) || []).filter((pt) => {
          const t = new Date(pt.recordedAt).getTime();
          return t >= startMs && t <= endMs;
        });
      });
      const reach = calculateCampaignReach({
        budget: cObj.budget,
        taxRate: cObj.taxRate,
        pointsByVehicle,
      });
      const report = buildCampaignQrReport(
        cObj,
        eventsByCampaign.get(String(campaign._id)) || [],
        reach
      );
      return {
        ...report,
        qrScanUrl: buildQrTargetUrl(req, cObj.qrCode),
      };
    });

    const totals = reports.reduce(
      (acc, r) => ({
        campaigns: acc.campaigns + 1,
        totalScans: acc.totalScans + r.totalScans,
        uniqueScans: acc.uniqueScans + r.uniqueScans,
        leads: acc.leads + r.leads,
        couponClaims: acc.couponClaims + r.couponClaims,
        couponRedemptions: acc.couponRedemptions + r.couponRedemptions,
        totalConversions: acc.totalConversions + r.totalConversions,
        totalSpend: Math.round((acc.totalSpend + r.totalSpend) * 100) / 100,
        estimatedRevenue: Math.round((acc.estimatedRevenue + r.estimatedRevenue) * 100) / 100,
        distanceKm: Math.round((acc.distanceKm + (r.distanceKm || 0)) * 100) / 100,
        estimatedImpressions: acc.estimatedImpressions + (r.estimatedImpressions || 0),
      }),
      {
        campaigns: 0,
        totalScans: 0,
        uniqueScans: 0,
        leads: 0,
        couponClaims: 0,
        couponRedemptions: 0,
        totalConversions: 0,
        totalSpend: 0,
        estimatedRevenue: 0,
        distanceKm: 0,
        estimatedImpressions: 0,
      }
    );
    totals.netReturn = Math.round((totals.estimatedRevenue - totals.totalSpend) * 100) / 100;
    totals.roiPercent =
      totals.totalSpend > 0
        ? Math.round((totals.netReturn / totals.totalSpend) * 10000) / 100
        : 0;

    return res.status(200).json({ success: true, totals, reports });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// AUTH: Get leads & coupon claims for a campaign
export const getCampaignQrLeads = async (req, res) => {
  try {
    const check = await getAuthorizedCampaign(req, req.params.campaignId);
    if (check.status) {
      return res.status(check.status).json({ success: false, message: check.message });
    }

    const leads = await QrEvent.find({
      campaign: check.campaign._id,
      eventType: { $in: ["lead", "coupon_claim", "coupon_redeem"] },
    })
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    return res.status(200).json({ success: true, leads });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// AUTH: Mark a lead/coupon claim as redeemed (or record conversion order value)
export const markQrEventRedeemed = async (req, res) => {
  try {
    if (req.user.role === "client" && req.user.clientRole === "viewer") {
      return res.status(403).json({ success: false, message: "Viewer role is read-only" });
    }
    const event = await QrEvent.findById(req.params.eventId);
    if (!event) return res.status(404).json({ success: false, message: "QR event not found" });

    const check = await getAuthorizedCampaign(req, event.campaign);
    if (check.status) {
      return res.status(check.status).json({ success: false, message: check.message });
    }

    const orderValue = Number(req.body?.orderValue ?? check.campaign.estimatedOrderValue ?? 0);
    if (!Number.isFinite(orderValue) || orderValue < 0) {
      return res.status(400).json({ success: false, message: "Invalid order value" });
    }

    event.redeemed = true;
    event.redeemedAt = new Date();
    event.orderValue = orderValue;
    await event.save();

    await addAuditLog({
      req,
      action: "qr_event.redeemed",
      entityType: "qr_event",
      entityId: event._id,
      after: { redeemed: true, orderValue },
    });

    return res.status(200).json({ success: true, event });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// AUTH: Update campaign QR URL, promo code & ROI metrics
export const updateCampaignQrRoi = async (req, res) => {
  try {
    if (req.user.role === "client" && req.user.clientRole === "viewer") {
      return res.status(403).json({ success: false, message: "Viewer role is read-only" });
    }
    const check = await getAuthorizedCampaign(req, req.params.campaignId);
    if (check.status) {
      return res.status(check.status).json({ success: false, message: check.message });
    }

    const campaign = check.campaign;
    const {
      destinationUrl,
      promoCode,
      offerTitle,
      scanLandingMode,
      estimatedOrderValue,
      manualConversions,
    } = req.body || {};

    if (destinationUrl !== undefined) {
      const clean = String(destinationUrl || "").trim();
      if (clean) {
        try {
          const parsed = new URL(clean);
          if (!["http:", "https:"].includes(parsed.protocol)) {
            return res.status(400).json({ success: false, message: "URL must start with http:// or https://" });
          }
          campaign.destinationUrl = parsed.toString();
        } catch {
          return res.status(400).json({ success: false, message: "Enter a valid website URL" });
        }
      } else {
        campaign.destinationUrl = "";
      }
    }
    if (promoCode !== undefined) campaign.promoCode = String(promoCode).trim().toUpperCase();
    if (offerTitle !== undefined) campaign.offerTitle = String(offerTitle).trim();
    if (scanLandingMode !== undefined && ["landing", "direct"].includes(scanLandingMode)) {
      campaign.scanLandingMode = scanLandingMode;
    }
    if (estimatedOrderValue !== undefined) {
      const v = Number(estimatedOrderValue);
      if (!Number.isFinite(v) || v < 0) {
        return res.status(400).json({ success: false, message: "Estimated order value must be >= 0" });
      }
      campaign.estimatedOrderValue = v;
    }
    if (manualConversions !== undefined) {
      const v = Number(manualConversions);
      if (!Number.isFinite(v) || v < 0) {
        return res.status(400).json({ success: false, message: "Manual conversions must be >= 0" });
      }
      campaign.manualConversions = Math.floor(v);
    }

    await campaign.save();
    return res.status(200).json({ success: true, campaign });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
