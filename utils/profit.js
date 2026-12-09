import { getAssignmentActiveDays } from "./assignmentActivity.js";

/*
 * eVijay Ads - profit & pricing maths (pure functions, no database access).
 *
 * Money rules used everywhere:
 *  - Campaign "budget" is the PRE-GST amount the client agreed to pay.
 *  - GST (taxRate) is collected from the client and handed to the government,
 *    so it is never counted as revenue or profit.
 *  - "partnerSharePercent" = share of the client's pre-GST rate that goes to the
 *    partner (e-rickshaw owner). The rest covers direct costs and platform profit.
 *  - Direct costs: print + installation per vehicle (one time) and
 *    overhead per vehicle per day (GPS/server/SMS/support/field visits).
 */

export const DEFAULT_PARTNER_SHARE_PERCENT = 35;
const DAY_MS = 24 * 60 * 60 * 1000;

export const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const num = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const percentOf = (part, whole) => (whole > 0 ? round2((part / whole) * 100) : 0);

const utcDay = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
};

/** Inclusive number of calendar days between two dates (start and end day both count). */
export const inclusiveDays = (startDate, endDate) => {
  const start = utcDay(startDate);
  const end = utcDay(endDate);
  if (start === null || end === null || end < start) return 0;
  return Math.round((end - start) / DAY_MS) + 1;
};

/**
 * What-if calculator used by the admin "Pricing Planner".
 * Splits one client rate into partner payout, direct costs and platform profit.
 */
export const calculatePlanner = ({
  vehicles,
  days,
  clientRatePerVehicleDay,
  taxRate = 0,
  partnerSharePercent = DEFAULT_PARTNER_SHARE_PERCENT,
  printInstallCostPerVehicle = 0,
  overheadPerVehicleDay = 0,
}) => {
  const vehicleCount = Math.max(0, Math.floor(num(vehicles)));
  const dayCount = Math.max(0, Math.floor(num(days)));
  const rate = Math.max(0, num(clientRatePerVehicleDay));
  const tax = Math.min(100, Math.max(0, num(taxRate)));
  const share = Math.min(100, Math.max(0, num(partnerSharePercent)));
  const printCost = Math.max(0, num(printInstallCostPerVehicle));
  const overhead = Math.max(0, num(overheadPerVehicleDay));

  const vehicleDays = vehicleCount * dayCount;
  const revenue = round2(vehicleDays * rate);
  const gst = round2((revenue * tax) / 100);
  const clientTotal = round2(revenue + gst);
  const partnerPayout = round2((revenue * share) / 100);
  const printInstall = round2(vehicleCount * printCost);
  const overheadTotal = round2(vehicleDays * overhead);
  const directCosts = round2(printInstall + overheadTotal);
  const netProfit = round2(revenue - partnerPayout - directCosts);
  const partnerDailyRate = round2((rate * share) / 100);

  return {
    vehicleDays,
    revenue,
    gst,
    clientTotal,
    partnerPayout,
    printInstall,
    overhead: overheadTotal,
    directCosts,
    netProfit,
    marginPercent: percentOf(netProfit, revenue),
    partnerPercentOfRevenue: percentOf(partnerPayout, revenue),
    directCostPercentOfRevenue: percentOf(directCosts, revenue),
    partnerDailyRate,
    partnerMonthlyPerVehicle: round2(partnerDailyRate * 30),
    profitPerVehicle: vehicleCount ? round2(netProfit / vehicleCount) : 0,
    // Highest partner share (%) before the campaign stops making a profit.
    breakEvenSharePercent:
      revenue > 0 ? Math.max(0, round2(((revenue - directCosts) / revenue) * 100)) : 0,
  };
};

/**
 * Suggested partner daily rate for a campaign. This is only a SUGGESTION: the admin
 * still types the final rate on every assignment (it is stored with the assignment).
 */
export const suggestPartnerDailyRate = ({
  budget,
  vehicleCapacity,
  startDate,
  endDate,
  partnerSharePercent = DEFAULT_PARTNER_SHARE_PERCENT,
}) => {
  const capacity = num(vehicleCapacity, 0);
  const days = inclusiveDays(startDate, endDate);
  const share = Math.min(100, Math.max(0, num(partnerSharePercent)));
  if (!(capacity > 0) || days <= 0 || !(num(budget) > 0)) {
    return {
      suggestedRate: null,
      reason: "Set campaign budget, vehicle capacity and dates to get a suggestion",
    };
  }
  const clientRatePerVehicleDay = round2(num(budget) / (capacity * days));
  return {
    suggestedRate: round2((clientRatePerVehicleDay * share) / 100),
    clientRatePerVehicleDay,
    partnerSharePercent: share,
    days,
    vehicleCapacity: capacity,
  };
};

const idOf = (value) => String(value?._id || value || "");

/**
 * Real profit of one campaign from its assignments, partner ledger and client payments.
 *  - expectedProfit: contract value minus partner/direct cost for the whole term
 *  - cashProfit: money received so far (ex-GST) minus cost incurred so far
 */
export const calculateCampaignProfit = ({
  campaign,
  assignments = [],
  earnings = [],
  payments = [],
  now = new Date(),
}) => {
  const share = num(campaign.partnerSharePercent, DEFAULT_PARTNER_SHARE_PERCENT);
  const printCost = num(campaign.printInstallCostPerVehicle);
  const overheadPerDay = num(campaign.overheadPerVehicleDay);
  const taxRate = num(campaign.taxRate);
  const budget = num(campaign.budget);

  let accruedPartnerCost = 0;
  let projectedPartnerCost = 0;
  let vehicleDaysToDate = 0;
  let vehicleDaysProjected = 0;
  const vehicles = new Set();

  assignments.forEach((assignment) => {
    const rate = num(assignment.partnerDailyRate);
    const accruedDays = getAssignmentActiveDays(assignment, now);
    const finished = ["Stopped", "Completed"].includes(assignment.status);
    const plannedDays = inclusiveDays(assignment.startDate, assignment.endDate);
    const projectedDays = finished ? accruedDays : Math.max(accruedDays, plannedDays);

    accruedPartnerCost += accruedDays * rate;
    projectedPartnerCost += projectedDays * rate;
    vehicleDaysToDate += accruedDays;
    vehicleDaysProjected += projectedDays;
    if (accruedDays > 0 || !finished) vehicles.add(idOf(assignment.vehicle));
  });

  const printInstall = round2(vehicles.size * printCost);
  const overheadToDate = round2(vehicleDaysToDate * overheadPerDay);
  const overheadProjected = round2(vehicleDaysProjected * overheadPerDay);

  const tax = round2((budget * taxRate) / 100);
  const contractTotal = round2(budget + tax);
  const received = round2(
    payments
      .filter((payment) => payment.status === "Paid")
      .reduce((total, payment) => total + num(payment.amount), 0)
  );
  const receivedExTax = round2(received / (1 + taxRate / 100));

  const assignmentIds = new Set(assignments.map((assignment) => idOf(assignment)));
  const ledger = earnings.filter(
    (earning) =>
      earning.status !== "Voided" &&
      (assignmentIds.has(idOf(earning.assignment)) ||
        (!earning.assignment && earning.campaign === campaign.campaignName))
  );
  const partnerPaid = round2(
    ledger.filter((e) => e.status === "Paid").reduce((t, e) => t + num(e.amount), 0)
  );
  const partnerPending = round2(
    ledger.filter((e) => e.status === "Pending").reduce((t, e) => t + num(e.amount), 0)
  );

  const expectedCost = round2(projectedPartnerCost + printInstall + overheadProjected);
  const costToDate = round2(accruedPartnerCost + printInstall + overheadToDate);
  const expectedProfit = round2(budget - expectedCost);
  const cashProfit = round2(receivedExTax - costToDate);

  return {
    campaignId: idOf(campaign),
    campaignName: campaign.campaignName,
    clientName: campaign.clientName,
    status: campaign.status,
    partnerSharePercent: share,
    vehicles: vehicles.size,
    contractValue: round2(budget),
    gst: tax,
    contractTotal,
    received,
    outstanding: round2(Math.max(0, contractTotal - received)),
    partnerCostProjected: round2(projectedPartnerCost),
    partnerCostToDate: round2(accruedPartnerCost),
    partnerPaid,
    partnerPending,
    printInstallCost: printInstall,
    overheadProjected,
    overheadToDate,
    expectedProfit,
    expectedMarginPercent: percentOf(expectedProfit, budget),
    cashProfit,
    actualPartnerPercent: percentOf(projectedPartnerCost, budget),
  };
};

export const summarizeProfit = (rows) => {
  const sum = (key) => round2(rows.reduce((total, row) => total + num(row[key]), 0));
  const contractValue = sum("contractValue");
  const expectedProfit = sum("expectedProfit");
  return {
    campaigns: rows.length,
    contractValue,
    gst: sum("gst"),
    received: sum("received"),
    outstanding: sum("outstanding"),
    partnerCostProjected: sum("partnerCostProjected"),
    partnerPaid: sum("partnerPaid"),
    partnerPending: sum("partnerPending"),
    printInstallCost: sum("printInstallCost"),
    overheadProjected: sum("overheadProjected"),
    expectedProfit,
    expectedMarginPercent: percentOf(expectedProfit, contractValue),
    cashProfit: sum("cashProfit"),
  };
};

/**
 * Partner-level earnings & platform profit contribution.
 * For each partner, computes their earned payouts (accrued/paid/pending),
 * active days, assignments, and proportional share of campaign revenue & profit.
 */
export const calculatePartnerProfits = ({
  partners = [],
  campaigns = [],
  assignments = [],
  earnings = [],
  now = new Date(),
}) => {
  const campaignMap = new Map(campaigns.map((c) => [idOf(c), c]));

  // Compute total projected vehicle-days per campaign so revenue can be attributed proportionally.
  const totalCampaignVehicleDays = new Map();
  assignments.forEach((assignment) => {
    const cid = idOf(assignment.campaign);
    const accruedDays = getAssignmentActiveDays(assignment, now);
    const finished = ["Stopped", "Completed"].includes(assignment.status);
    const plannedDays = inclusiveDays(assignment.startDate, assignment.endDate);
    const projectedDays = finished ? accruedDays : Math.max(accruedDays, plannedDays);
    totalCampaignVehicleDays.set(cid, (totalCampaignVehicleDays.get(cid) || 0) + projectedDays);
  });

  const assignmentsByVehicle = new Map();
  assignments.forEach((assignment) => {
    const vNum = String(assignment.vehicleNumber || "").trim().toUpperCase();
    if (!vNum) return;
    if (!assignmentsByVehicle.has(vNum)) assignmentsByVehicle.set(vNum, []);
    assignmentsByVehicle.get(vNum).push(assignment);
  });

  return partners.map((partner) => {
    const vNum = String(partner.vehicle || "").trim().toUpperCase();
    const partnerAssignments = assignmentsByVehicle.get(vNum) || [];
    const assignmentIds = new Set(partnerAssignments.map((a) => idOf(a)));

    let activeAssignments = 0;
    let totalActiveDays = 0;
    let accruedPartnerEarnings = 0;
    let projectedPartnerEarnings = 0;
    let attributedRevenue = 0;
    let printInstallCost = 0;
    let overheadCost = 0;

    partnerAssignments.forEach((assignment) => {
      if (assignment.status === "Active") activeAssignments += 1;
      const rate = num(assignment.partnerDailyRate);
      const accruedDays = getAssignmentActiveDays(assignment, now);
      const finished = ["Stopped", "Completed"].includes(assignment.status);
      const plannedDays = inclusiveDays(assignment.startDate, assignment.endDate);
      const projectedDays = finished ? accruedDays : Math.max(accruedDays, plannedDays);

      totalActiveDays += accruedDays;
      accruedPartnerEarnings += accruedDays * rate;
      projectedPartnerEarnings += projectedDays * rate;

      const campaign = campaignMap.get(idOf(assignment.campaign));
      if (campaign) {
        const totalDays = totalCampaignVehicleDays.get(idOf(campaign)) || 0;
        if (totalDays > 0) {
          attributedRevenue += (num(campaign.budget) * projectedDays) / totalDays;
        }
        if (accruedDays > 0 || !finished) {
          printInstallCost += num(campaign.printInstallCostPerVehicle);
        }
        overheadCost += projectedDays * num(campaign.overheadPerVehicleDay);
      }
    });

    const partnerLedger = earnings.filter(
      (earning) =>
        earning.status !== "Voided" &&
        (idOf(earning.partnerId) === idOf(partner) ||
          assignmentIds.has(idOf(earning.assignment)) ||
          (!earning.partnerId &&
            String(earning.vehicle || "").trim().toUpperCase() === vNum))
    );

    const paidAmount = round2(
      partnerLedger.filter((e) => e.status === "Paid").reduce((t, e) => t + num(e.amount), 0)
    );
    const pendingAmount = round2(
      partnerLedger.filter((e) => e.status === "Pending").reduce((t, e) => t + num(e.amount), 0)
    );
    const ledgerTotal = round2(paidAmount + pendingAmount);
    const partnerEarned = Math.max(ledgerTotal, round2(accruedPartnerEarnings));

    const revenueGenerated = round2(attributedRevenue);
    const directCosts = round2(printInstallCost + overheadCost);
    const netPlatformProfit = round2(revenueGenerated - round2(projectedPartnerEarnings) - directCosts);

    return {
      partnerId: idOf(partner),
      partnerCode: partner.partnerId || "",
      partnerName: partner.name,
      phone: partner.phone || "",
      vehicleNumber: vNum,
      city: partner.city || "",
      status: partner.status || "Pending",
      assignmentsCount: partnerAssignments.length,
      activeAssignments,
      totalActiveDays,
      partnerEarned,
      projectedPartnerEarnings: round2(projectedPartnerEarnings),
      paidAmount,
      pendingAmount,
      revenueGenerated,
      directCosts,
      netPlatformProfit,
      marginPercent: percentOf(netPlatformProfit, revenueGenerated),
    };
  });
};
