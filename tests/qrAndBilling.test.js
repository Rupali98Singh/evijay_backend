import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { buildCampaignQrReport, calculateRoiMetrics } from "../utils/qrAnalytics.js";
import {
  computeInvoiceAmounts,
  generateInvoicePdfBuffer,
} from "../utils/invoiceService.js";
import {
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
  createDemoPaymentSignature,
  verifyPaymentAttempt,
} from "../utils/razorpay.js";
import {
  haversineKm,
  calculateRouteMetrics,
  calculateCampaignReach,
} from "../utils/geoAnalytics.js";

test("calculateRoiMetrics computes CPS, CPL, CPA, ROI % and ROAS accurately", () => {
  const roi = calculateRoiMetrics({
    budget: 10000,
    taxRate: 18,
    scans: 100,
    uniqueScans: 80,
    leads: 20,
    couponClaims: 15,
    couponRedemptions: 10,
    manualConversions: 5,
    estimatedOrderValue: 2000,
  });

  assert.equal(roi.totalSpend, 11800);
  assert.equal(roi.totalConversions, 15);
  assert.equal(roi.estimatedRevenue, 30000);
  assert.equal(roi.netReturn, 18200);
  assert.equal(roi.costPerScan, 118);
  assert.equal(roi.costPerLead, 590);
  assert.equal(roi.roiPercent, 154.24);
  assert.equal(roi.roas, 2.54);
});

test("buildCampaignQrReport aggregates scans, unique visitors, leads, redemptions and vehicles", () => {
  const campaign = {
    _id: "camp-1",
    campaignName: "Diwali Offer",
    clientName: "Sharma Sweets",
    status: "Active",
    city: "Lucknow",
    qrCode: "EVJ-TEST01",
    budget: 5000,
    taxRate: 0,
    estimatedOrderValue: 500,
    manualConversions: 2,
  };
  const events = [
    { eventType: "scan", visitorHash: "u1", deviceType: "Mobile", vehicleNumber: "UP32AB1001", createdAt: "2026-12-01T10:00:00Z" },
    { eventType: "scan", visitorHash: "u1", deviceType: "Mobile", vehicleNumber: "UP32AB1001", createdAt: "2026-12-01T11:00:00Z" },
    { eventType: "scan", visitorHash: "u2", deviceType: "Desktop", vehicleNumber: "UP32AB1002", createdAt: "2026-12-02T10:00:00Z" },
    { eventType: "lead", redeemed: true, orderValue: 1200, createdAt: "2026-12-02T12:00:00Z" },
    { eventType: "lead", redeemed: false, createdAt: "2026-12-02T13:00:00Z" },
    { eventType: "website_click", createdAt: "2026-12-02T14:00:00Z" },
  ];

  const report = buildCampaignQrReport(campaign, events);
  assert.equal(report.totalScans, 3);
  assert.equal(report.uniqueScans, 2);
  assert.equal(report.leads, 2);
  assert.equal(report.couponRedemptions, 1);
  assert.equal(report.totalConversions, 3);
  assert.equal(report.websiteClicks, 1);
  assert.equal(report.vehicleBreakdown[0].vehicleNumber, "UP32AB1001");
  assert.equal(report.vehicleBreakdown[0].count, 2);
  // 1200 tracked + 2 * 500 manual = 2200 revenue
  assert.equal(report.estimatedRevenue, 2200);
});

test("computeInvoiceAmounts computes tax, balance due and status transitions", () => {
  const unpaid = computeInvoiceAmounts({
    budget: 10000,
    taxRate: 18,
    amountPaid: 0,
    dueDate: "2026-12-20",
    now: new Date("2026-12-05"),
  });
  assert.equal(unpaid.totalAmount, 11800);
  assert.equal(unpaid.balanceDue, 11800);
  assert.equal(unpaid.status, "Unpaid");

  const partial = computeInvoiceAmounts({
    budget: 10000,
    taxRate: 18,
    amountPaid: 5000,
    dueDate: "2026-12-20",
    now: new Date("2026-12-05"),
  });
  assert.equal(partial.balanceDue, 6800);
  assert.equal(partial.status, "Partial");

  const paid = computeInvoiceAmounts({
    budget: 10000,
    taxRate: 18,
    amountPaid: 11800,
    dueDate: "2026-12-01",
    now: new Date("2026-12-05"),
  });
  assert.equal(paid.balanceDue, 0);
  assert.equal(paid.status, "Paid");

  const overdue = computeInvoiceAmounts({
    budget: 10000,
    taxRate: 18,
    amountPaid: 0,
    dueDate: "2026-12-01",
    now: new Date("2026-12-05"),
  });
  assert.equal(overdue.status, "Overdue");
});

test("Razorpay HMAC payment and webhook signature verification", () => {
  const secret = "rzp_test_secret_123";
  const orderId = "order_ABC123";
  const paymentId = "pay_XYZ789";
  const validSig = crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  assert.equal(verifyRazorpaySignature({ orderId, paymentId, signature: validSig, secret }), true);
  assert.equal(verifyRazorpaySignature({ orderId, paymentId, signature: "tampered", secret }), false);

  const demoSig = createDemoPaymentSignature({ orderId: "order_demo_1", paymentId: "pay_demo_1" });
  assert.equal(
    verifyPaymentAttempt({
      orderId: "order_demo_1",
      paymentId: "pay_demo_1",
      signature: demoSig,
      mode: "demo",
    }),
    true
  );

  const rawBody = JSON.stringify({ event: "payment.captured" });
  const webhookSig = crypto.createHmac("sha256", "whsec_123").update(rawBody).digest("hex");
  assert.equal(
    verifyRazorpayWebhookSignature({ rawBody, signature: webhookSig, webhookSecret: "whsec_123" }),
    true
  );
});

test("generateInvoicePdfBuffer produces a valid PDF document", async () => {
  const pdf = await generateInvoicePdfBuffer({
    invoice: {
      invoiceNumber: "INV-2026-TEST01",
      clientName: "Sharma Sweets",
      clientGstin: "09ABCDE1234F1Z5",
      clientBillingAddress: "12 MG Road, Lucknow",
      campaignName: "Diwali Sweets Festival",
      subtotal: 10000,
      taxRate: 18,
      taxAmount: 1800,
      totalAmount: 11800,
      amountPaid: 5000,
      balanceDue: 6800,
      status: "Partial",
      issueDate: "2026-12-01",
      dueDate: "2026-12-10",
    },
    campaign: { startDate: "2026-12-01", endDate: "2026-12-30" },
    client: { name: "Rakesh Sharma" },
    payments: [{ date: "2026-12-02", method: "Razorpay", transactionReference: "pay_123", status: "Paid", amount: 5000 }],
  });

  assert.ok(Buffer.isBuffer(pdf));
  assert.ok(pdf.length > 1000);
  assert.equal(pdf.subarray(0, 5).toString("utf8"), "%PDF-");
});

test("geoAnalytics calculates realistic route distance, impressions and CPM while filtering GPS spikes", () => {
  const d = haversineKm(26.8467, 80.9462, 26.8567, 80.9462);
  assert.ok(d > 1.0 && d < 1.2);

  const metrics = calculateRouteMetrics(
    [
      { latitude: 26.8467, longitude: 80.9462, recordedAt: "2026-12-01T10:00:00Z" },
      { latitude: 26.8567, longitude: 80.9462, recordedAt: "2026-12-01T10:05:00Z" },
      // GPS teleport spike (Delhi) in 1 minute -> should be ignored
      { latitude: 28.6139, longitude: 77.2090, recordedAt: "2026-12-01T10:06:00Z" },
    ],
    { impressionsPerKm: 350 }
  );

  assert.ok(metrics.distanceKm > 1.0 && metrics.distanceKm < 1.2);
  assert.equal(metrics.activeMinutes, 6);
  assert.ok(metrics.estimatedImpressions >= 350);

  const reach = calculateCampaignReach({
    budget: 1000,
    taxRate: 18,
    pointsByVehicle: [[
      { latitude: 26.8467, longitude: 80.9462, recordedAt: "2026-12-01T10:00:00Z" },
      { latitude: 26.8567, longitude: 80.9462, recordedAt: "2026-12-01T10:05:00Z" },
    ]],
    impressionsPerKm: 500,
  });
  assert.ok(reach.estimatedImpressions > 500);
  assert.ok(reach.cpm > 0);
});
