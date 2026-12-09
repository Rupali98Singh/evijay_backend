/*
 * Demo data + login accounts for every role.
 *   npm run seed            -> adds demo data if the database is empty
 *   npm run seed -- --reset -> wipes the eVijay collections first (development only!)
 * Passwords are printed at the end and also listed in docs/LOGIN_CREDENTIALS.md.
 */
import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import Client from "../models/Client.js";
import Partner from "../models/Partner.js";
import Vehicle from "../models/Vehicle.js";
import Campaign from "../models/Campaign.js";
import Assignment from "../models/Assignment.js";
import Payment from "../models/Payment.js";
import Earning from "../models/Earning.js";
import Support from "../models/Support.js";
import AdRequest from "../models/AdRequest.js";
import GPSLocation from "../models/GPSLocation.js";
import PayoutBatch from "../models/PayoutBatch.js";
import QrEvent from "../models/QrEvent.js";
import Invoice from "../models/Invoice.js";
import { accrueAssignment } from "../utils/accrual.js";
import { ensureCampaignInvoice } from "../utils/invoiceService.js";

const reset = process.argv.includes("--reset");
if (reset && process.env.NODE_ENV === "production") {
  console.error("Refusing to --reset in production.");
  process.exit(1);
}

const day = (offset) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};
const hash = (password) => bcrypt.hash(password, 10);

const STAFF = [
  { name: "Super Admin", email: "admin@evijayads.com", phone: "9000000001", role: "admin", password: "Admin@12345" },
  { name: "Operations Admin", email: "ops@evijayads.com", phone: "9000000002", role: "operations_admin", password: "Ops@12345" },
  { name: "Finance Admin", email: "finance@evijayads.com", phone: "9000000003", role: "finance_admin", password: "Finance@12345" },
  { name: "Support Staff", email: "support@evijayads.com", phone: "9000000004", role: "support_staff", password: "Support@12345" },
];

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI);
  if (reset) {
    await Promise.all(
      [User, Client, Partner, Vehicle, Campaign, Assignment, Payment, Earning, Support, AdRequest, GPSLocation, PayoutBatch, QrEvent, Invoice]
        .map((model) => model.deleteMany({}))
    );
    console.log("Existing data removed.");
  } else if (await User.countDocuments()) {
    console.log("Database already has users - nothing seeded. Use `npm run seed -- --reset` to start fresh (development only).");
    await mongoose.disconnect();
    return;
  }

  for (const staff of STAFF) {
    await User.create({ ...staff, password: await hash(staff.password) });
  }

  // ---- Clients (two independent advertisers, one with two users) ----
  const sharma = await Client.create({
    name: "Rakesh Sharma", companyName: "Sharma Sweets", email: "sharma@client.com", phone: "9100000001",
    billingAddress: "12 MG Road, Lucknow", gstin: "09ABCDE1234F1Z5",
  });
  const royal = await Client.create({
    name: "Anita Verma", companyName: "Royal Motors", email: "royal@client.com", phone: "9100000002",
    billingAddress: "45 Civil Lines, Kanpur",
  });
  const clientUsers = [
    { name: "Rakesh Sharma", email: "sharma@client.com", phone: "9100000001", clientId: sharma._id, clientRole: "owner", password: "Client@12345" },
    { name: "Neha Sharma", email: "neha@sharma.com", phone: "9100000011", clientId: sharma._id, clientRole: "viewer", password: "Viewer@12345" },
    { name: "Anita Verma", email: "royal@client.com", phone: "9100000002", clientId: royal._id, clientRole: "owner", password: "Client@12345" },
  ];
  // The client has one record with email unique; second Sharma user shares the client record.
  for (const u of clientUsers) {
    await User.create({ ...u, role: "client", password: await hash(u.password) });
  }

  // ---- Partners + vehicles ----
  const partnerRows = [
    { name: "Ramesh Kumar", phone: "9200000001", email: "ramesh@partner.com", vehicle: "UP32AB1001", city: "Lucknow", status: "Active" },
    { name: "Suresh Yadav", phone: "9200000002", email: "suresh@partner.com", vehicle: "UP32AB1002", city: "Lucknow", status: "Active" },
    { name: "Mahesh Singh", phone: "9200000003", email: "mahesh@partner.com", vehicle: "UP32AB1003", city: "Lucknow", status: "Active" },
    { name: "Dinesh Gupta", phone: "9200000004", email: "dinesh@partner.com", vehicle: "UP78CD2001", city: "Kanpur", status: "Active" },
    { name: "Ajay Verma", phone: "9200000005", email: "ajay@partner.com", vehicle: "UP78CD2002", city: "Kanpur", status: "Active" },
    { name: "Pappu Mishra", phone: "9200000006", email: "pappu@partner.com", vehicle: "UP32EF3001", city: "Lucknow", status: "Pending" },
  ];
  const vehicles = {};
  for (const row of partnerRows) {
    const user = await User.create({
      name: row.name, email: row.email, phone: row.phone, role: "partner", password: await hash("Partner@12345"),
    });
    await Partner.create({
      ...row, user: user._id, gps: "Online", operatingZone: `${row.city} City`, upiId: `${row.phone}@upi`,
      gpsConsentAt: new Date(), gpsConsentVersion: "v1",
    });
    const vehicle = await Vehicle.create({
      vehicleNumber: row.vehicle, partnerName: row.name, partnerPhone: row.phone, city: row.city,
      status: row.status === "Active" ? "Active" : "Inactive",
      latitude: row.city === "Lucknow" ? 26.8467 : 26.4499,
      longitude: row.city === "Lucknow" ? 80.9462 : 80.3319,
      accuracy: 12, speed: 18, lastLocationUpdate: new Date(), gps: "Online", gpsStatus: "Online",
    });
    vehicles[row.vehicle] = vehicle;
    // a small route trail for the client map
    for (let i = 0; i < 8; i += 1) {
      await GPSLocation.create({
        vehicle: vehicle._id, vehicleNumber: row.vehicle,
        latitude: vehicle.latitude + i * 0.0007, longitude: vehicle.longitude + i * 0.0005,
        accuracy: 12, speed: 15 + i, recordedAt: new Date(Date.now() - (8 - i) * 15 * 60 * 1000),
      });
    }
  }
  // Pappu's registration is pending approval and his GPS is not live.
  await Vehicle.updateOne({ vehicleNumber: "UP32EF3001" }, { gps: "Offline", gpsStatus: "Unavailable", lastLocationUpdate: null });
  await Partner.updateOne({ vehicle: "UP32EF3001" }, { gps: "Offline" });

  // ---- Campaigns (profit model: client pays Rs 80/vehicle/day, partner gets 35%) ----
  // Diwali: 3 vehicles x 30 days x 80 = 7,200 ; GST 18%.
  const diwali = await Campaign.create({
    campaignName: "Diwali Sweets Festival", clientId: sharma._id, clientName: "Sharma Sweets",
    description: "Festival offer on boxes of sweets", city: "Lucknow", targetAreas: ["Hazratganj", "Aminabad"],
    billingModel: "Per Vehicle Per Day", budget: 7200, taxRate: 18, vehicleCapacity: 3,
    partnerSharePercent: 35, printInstallCostPerVehicle: 250, overheadPerVehicleDay: 4,
    destinationUrl: "https://sharmasweets.example.com", promoCode: "DIWALI20",
    offerTitle: "Flat 20% Off on Festival Gift Boxes", scanLandingMode: "landing",
    estimatedOrderValue: 650, manualConversions: 8,
    startDate: day(-10), endDate: day(19), status: "Active",
  });
  // Royal Motors: fixed package 2 vehicles x 30 days = 4,800 ; GST 18%.
  const winter = await Campaign.create({
    campaignName: "Royal Winter Offer", clientId: royal._id, clientName: "Royal Motors",
    description: "Zero down payment winter offer", city: "Kanpur", targetAreas: ["Swaroop Nagar"],
    billingModel: "Fixed Package", budget: 4800, taxRate: 18, vehicleCapacity: 2,
    partnerSharePercent: 35, printInstallCostPerVehicle: 250, overheadPerVehicleDay: 4,
    destinationUrl: "https://royalmotors.example.com", promoCode: "WINTER0",
    offerTitle: "Zero Down Payment EV Scooter Offer", scanLandingMode: "landing",
    estimatedOrderValue: 1800, manualConversions: 2,
    startDate: day(-5), endDate: day(24), status: "Active",
  });

  const assign = async (campaign, vehicleNumber, startOffset, endOffset, rate) => {
    const vehicle = vehicles[vehicleNumber];
    const startDate = day(startOffset);
    const assignment = await Assignment.create({
      campaign: campaign._id, campaignName: campaign.campaignName,
      vehicle: vehicle._id, vehicleNumber, partnerName: vehicle.partnerName,
      startDate, endDate: day(endOffset), status: "Active", partnerDailyRate: rate,
      statusHistory: [{ status: "Active", reason: "Seed assignment", changedAt: startDate }],
      installationInstaller: "Field team", installationPhotoUploadedAt: startDate,
      verificationStatus: "Approved", verifiedAt: startDate,
    });
    await accrueAssignment(assignment);
    return assignment;
  };
  // Partner daily rate 28 = 35% of Rs 80
  await assign(diwali, "UP32AB1001", -10, 19, 28);
  await assign(diwali, "UP32AB1002", -10, 19, 28);
  await assign(diwali, "UP32AB1003", -10, 19, 28);
  await assign(winter, "UP78CD2001", -5, 24, 28);
  await assign(winter, "UP78CD2002", -5, 24, 28);

  // ---- Client payments ----
  await Payment.create({ clientId: sharma._id, campaignId: diwali._id, client: "Sharma Sweets", campaign: diwali.campaignName, amount: 4000, date: day(-9), method: "UPI", status: "Paid", transactionReference: "UPI-SEED-1001", statusHistory: [{ status: "Paid" }] });
  await Payment.create({ clientId: sharma._id, campaignId: diwali._id, client: "Sharma Sweets", campaign: diwali.campaignName, amount: 4496, date: day(5), method: "Bank Transfer", status: "Pending", statusHistory: [{ status: "Pending" }] });
  await Payment.create({ clientId: royal._id, campaignId: winter._id, client: "Royal Motors", campaign: winter.campaignName, amount: 5664, date: day(-4), method: "Bank Transfer", status: "Paid", transactionReference: "NEFT-SEED-2001", statusHistory: [{ status: "Paid" }] });

  await ensureCampaignInvoice(diwali, sharma);
  await ensureCampaignInvoice(winter, royal);

  // ---- Sample QR scans, leads & coupon redemptions ----
  const qrSamples = [];
  for (let i = 0; i < 42; i += 1) {
    qrSamples.push({
      campaign: diwali._id, clientId: sharma._id, qrCode: diwali.qrCode,
      vehicleNumber: ["UP32AB1001", "UP32AB1002", "UP32AB1003"][i % 3],
      eventType: "scan", visitorHash: `v-diwali-${i % 28}`, deviceType: i % 5 === 0 ? "Desktop" : "Mobile",
      city: "Lucknow", createdAt: day(-(i % 7)),
    });
  }
  for (let i = 0; i < 12; i += 1) {
    qrSamples.push({
      campaign: diwali._id, clientId: sharma._id, qrCode: diwali.qrCode,
      vehicleNumber: ["UP32AB1001", "UP32AB1002"][i % 2],
      eventType: "lead", leadName: `Customer ${i + 1}`, leadPhone: `98000000${String(i).padStart(2, "0")}`,
      couponCode: "DIWALI20", redeemed: i < 7, redeemedAt: i < 7 ? new Date() : null, orderValue: i < 7 ? 700 : 0,
      city: "Lucknow", createdAt: day(-(i % 5)),
    });
  }
  for (let i = 0; i < 24; i += 1) {
    qrSamples.push({
      campaign: winter._id, clientId: royal._id, qrCode: winter.qrCode,
      vehicleNumber: ["UP78CD2001", "UP78CD2002"][i % 2],
      eventType: "scan", visitorHash: `v-winter-${i % 19}`, deviceType: "Mobile",
      city: "Kanpur", createdAt: day(-(i % 4)),
    });
  }
  await QrEvent.insertMany(qrSamples);

  // ---- One settled payout batch for Ramesh (shows reconciliation) ----
  const ramesh = await Partner.findOne({ vehicle: "UP32AB1001" });
  const rameshEarning = await Earning.findOne({ partnerId: ramesh._id, status: "Pending" });
  if (rameshEarning) {
    const paidAt = day(-1);
    rameshEarning.status = "Paid"; rameshEarning.paidAt = paidAt;
    rameshEarning.paymentMethod = "UPI"; rameshEarning.transactionReference = "UPI-PAYOUT-SEED-1";
    rameshEarning.payoutHistory.push({ event: "paid", amount: rameshEarning.amount, paidAt, method: "UPI", transactionReference: "UPI-PAYOUT-SEED-1" });
    await rameshEarning.save();
    await PayoutBatch.create({ batchNo: "PB-SEED-0001", partnerId: ramesh._id, partnerName: ramesh.name, earnings: [rameshEarning._id], totalAmount: rameshEarning.amount, method: "UPI", transactionReference: "UPI-PAYOUT-SEED-1", paidAt });
  }

  // ---- Support + ad request ----
  const pappu = await User.findOne({ email: "pappu@partner.com" });
  await Support.create({ ticketId: "TKT-0001", category: "Damaged Cover", priority: "High", status: "Open", user: pappu._id, userRole: "partner", name: pappu.name, subject: "Stepney cover torn", description: "The cover got torn at the edge, please replace." });
  const suresh = await Partner.findOne({ vehicle: "UP32AB1002" });
  void suresh;
  const ajayUser = await User.findOne({ email: "ajay@partner.com" });
  const ajay = await Partner.findOne({ user: ajayUser._id });
  await AdRequest.create({ user: ajayUser._id, partner: ajay._id, vehicle: vehicles["UP78CD2002"]._id, partnerName: ajay.name, vehicleNumber: "UP78CD2002", city: "Kanpur", status: "Pending" });

  console.log("\nSeed complete. Demo logins:\n");
  [...STAFF, ...clientUsers].forEach((u) => console.log(`  ${u.email.padEnd(24)} ${u.password}`));
  console.log(`  ${"<partner>@partner.com".padEnd(24)} Partner@12345  (ramesh, suresh, mahesh, dinesh, ajay, pappu)`);
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error("Seed failed:", error);
  await mongoose.disconnect();
  process.exit(1);
});
