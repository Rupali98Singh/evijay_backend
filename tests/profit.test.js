import test from "node:test";
import assert from "node:assert/strict";
import {
  calculatePlanner,
  calculateCampaignProfit,
  calculatePartnerProfits,
  suggestPartnerDailyRate,
  inclusiveDays,
  summarizeProfit,
} from "../utils/profit.js";
import { planEarningAdjustment } from "../utils/earningPlan.js";

test("planner splits revenue into partner, costs and profit (GST is pass-through)", () => {
  const plan = calculatePlanner({
    vehicles: 100,
    days: 30,
    clientRatePerVehicleDay: 80,
    taxRate: 18,
    partnerSharePercent: 35,
    printInstallCostPerVehicle: 250,
    overheadPerVehicleDay: 4,
  });
  assert.equal(plan.revenue, 240000);
  assert.equal(plan.gst, 43200);
  assert.equal(plan.clientTotal, 283200);
  assert.equal(plan.partnerPayout, 84000);
  assert.equal(plan.printInstall, 25000);
  assert.equal(plan.overhead, 12000);
  assert.equal(plan.netProfit, 119000);
  assert.equal(plan.partnerDailyRate, 28);
  assert.equal(plan.marginPercent, 49.58);
  // revenue = partner + costs + profit
  assert.equal(plan.partnerPayout + plan.directCosts + plan.netProfit, plan.revenue);
});

test("planner ignores negative or invalid input", () => {
  const plan = calculatePlanner({ vehicles: -5, days: "x", clientRatePerVehicleDay: 80 });
  assert.equal(plan.revenue, 0);
  assert.equal(plan.marginPercent, 0);
});

test("inclusiveDays counts both start and end day", () => {
  assert.equal(inclusiveDays("2026-12-01", "2026-12-30"), 30);
  assert.equal(inclusiveDays("2026-12-05", "2026-12-01"), 0);
});

test("suggested partner rate = budget per vehicle-day times share", () => {
  const result = suggestPartnerDailyRate({
    budget: 240000,
    vehicleCapacity: 100,
    startDate: "2026-12-01",
    endDate: "2026-12-30",
    partnerSharePercent: 35,
  });
  assert.equal(result.clientRatePerVehicleDay, 80);
  assert.equal(result.suggestedRate, 28);
  assert.equal(suggestPartnerDailyRate({ budget: 1000 }).suggestedRate, null);
});

const campaign = {
  _id: "c1",
  campaignName: "Diwali Sale",
  clientName: "Sharma Sweets",
  budget: 30000,
  taxRate: 18,
  partnerSharePercent: 35,
  printInstallCostPerVehicle: 250,
  overheadPerVehicleDay: 4,
  status: "Active",
};

test("campaign profit uses contract value, partner rate and direct costs", () => {
  const assignments = [
    { _id: "a1", campaign: "c1", vehicle: "v1", status: "Active", partnerDailyRate: 28, startDate: "2026-12-01", endDate: "2026-12-10" },
    { _id: "a2", campaign: "c1", vehicle: "v2", status: "Active", partnerDailyRate: 28, startDate: "2026-12-01", endDate: "2026-12-10" },
  ];
  const row = calculateCampaignProfit({
    campaign,
    assignments,
    earnings: [{ assignment: "a1", status: "Paid", amount: 100 }, { assignment: "a2", status: "Pending", amount: 50 }, { assignment: "a2", status: "Voided", amount: 999 }],
    payments: [{ status: "Paid", amount: 17700 }, { status: "Pending", amount: 17700 }],
    now: new Date("2026-12-05T10:00:00Z"),
  });
  // projected: 2 vehicles x 10 days x 28 = 560 partner, 500 print, 2x10x4 = 80 overhead
  assert.equal(row.partnerCostProjected, 560);
  assert.equal(row.printInstallCost, 500);
  assert.equal(row.overheadProjected, 80);
  assert.equal(row.expectedProfit, 30000 - 560 - 500 - 80);
  assert.equal(row.contractTotal, 35400);
  assert.equal(row.received, 17700);
  assert.equal(row.outstanding, 17700);
  assert.equal(row.partnerPaid, 100);
  assert.equal(row.partnerPending, 50);
  // received ex GST = 15000; cost so far = 5 days x 2 x 28 + 500 + 40
  assert.equal(row.cashProfit, 15000 - 280 - 500 - 40);
});

test("stopped assignments only cost the days they actually ran", () => {
  const stopped = {
    _id: "a1", campaign: "c1", vehicle: "v1", status: "Stopped", partnerDailyRate: 30,
    startDate: "2026-12-01", endDate: "2026-12-30",
    statusHistory: [
      { status: "Active", changedAt: "2026-12-01T00:00:00Z" },
      { status: "Stopped", changedAt: "2026-12-04T00:00:00Z" },
    ],
  };
  const row = calculateCampaignProfit({ campaign, assignments: [stopped], now: new Date("2026-12-20T00:00:00Z") });
  assert.equal(row.partnerCostProjected, 3 * 30);
});

test("summary adds campaigns together", () => {
  const total = summarizeProfit([
    { contractValue: 100, expectedProfit: 40 },
    { contractValue: 100, expectedProfit: 20 },
  ]);
  assert.equal(total.contractValue, 200);
  assert.equal(total.expectedProfit, 60);
  assert.equal(total.expectedMarginPercent, 30);
});

test("earning plan: new, update and top-up after payout", () => {
  assert.deepEqual(planEarningAdjustment({ activeDays: 5, existing: [] }), { action: "create", activeDays: 5 });
  assert.deepEqual(
    planEarningAdjustment({ activeDays: 8, existing: [{ _id: "e1", status: "Pending", activeDays: 5 }] }),
    { action: "update", earningId: "e1", activeDays: 8 }
  );
  // 10 days paid already, ad ran 14 days -> only 4 new days become pending
  assert.deepEqual(
    planEarningAdjustment({ activeDays: 14, existing: [{ _id: "e1", status: "Paid", activeDays: 10 }] }),
    { action: "create", activeDays: 4 }
  );
  assert.deepEqual(
    planEarningAdjustment({ activeDays: 10, existing: [{ _id: "e1", status: "Paid", activeDays: 10 }] }),
    { action: "none", activeDays: 0 }
  );
  // voided rows do not count
  assert.deepEqual(
    planEarningAdjustment({ activeDays: 3, existing: [{ _id: "e1", status: "Voided", activeDays: 3 }] }),
    { action: "create", activeDays: 3 }
  );
});

test("calculatePartnerProfits computes per-partner earnings, paid/pending and platform profit", () => {
  const partners = [
    { _id: "p1", partnerId: "PAR-0001", name: "Ramesh", vehicle: "UP32AB1001", city: "Lucknow", status: "Active" },
    { _id: "p2", partnerId: "PAR-0002", name: "Suresh", vehicle: "UP32AB1002", city: "Lucknow", status: "Active" },
  ];
  const assignments = [
    { _id: "a1", campaign: "c1", vehicle: "v1", vehicleNumber: "UP32AB1001", status: "Active", partnerDailyRate: 28, startDate: "2026-12-01", endDate: "2026-12-10" },
    { _id: "a2", campaign: "c1", vehicle: "v2", vehicleNumber: "UP32AB1002", status: "Active", partnerDailyRate: 28, startDate: "2026-12-01", endDate: "2026-12-10" },
  ];
  const earnings = [
    { _id: "e1", partnerId: "p1", assignment: "a1", vehicle: "UP32AB1001", status: "Paid", amount: 140 },
    { _id: "e2", partnerId: "p2", assignment: "a2", vehicle: "UP32AB1002", status: "Pending", amount: 140 },
  ];
  const result = calculatePartnerProfits({
    partners,
    campaigns: [campaign],
    assignments,
    earnings,
    now: new Date("2026-12-05T10:00:00Z"),
  });

  assert.equal(result.length, 2);
  assert.equal(result[0].partnerEarned, 140);
  assert.equal(result[0].paidAmount, 140);
  assert.equal(result[0].pendingAmount, 0);
  assert.equal(result[0].revenueGenerated, 15000);
  assert.equal(result[0].projectedPartnerEarnings, 280);
  assert.equal(result[0].directCosts, 250 + 40);
  assert.equal(result[0].netPlatformProfit, 15000 - 280 - 290);

  assert.equal(result[1].paidAmount, 0);
  assert.equal(result[1].pendingAmount, 140);
});
