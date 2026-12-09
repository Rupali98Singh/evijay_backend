import Assignment from "../models/Assignment.js";
import Earning from "../models/Earning.js";
import Partner from "../models/Partner.js";
import { getAssignmentActiveDays } from "./assignmentActivity.js";
import { planEarningAdjustment } from "./earningPlan.js";
import { addAuditLog } from "./audit.js";

/**
 * Bring the partner ledger of ONE assignment up to date.
 * Returns { earning, action } where action is "created" | "updated" | "none".
 */
export const accrueAssignment = async (assignment, { req = null, now = new Date() } = {}) => {
  const partner = await Partner.findOne({ vehicle: assignment.vehicleNumber });
  if (!partner) return { earning: null, action: "none", missingPartner: true };

  const dailyRate = Number(assignment.partnerDailyRate || 0);
  const activeDays = getAssignmentActiveDays(assignment, now);
  const existing = await Earning.find({
    assignment: assignment._id,
    status: { $ne: "Voided" },
  }).sort({ createdAt: 1 });

  const plan = planEarningAdjustment({ activeDays, existing });
  if (plan.action === "none") {
    return { earning: existing[existing.length - 1] || null, action: "none" };
  }

  let earning;
  if (plan.action === "update") {
    earning = existing.find((row) => String(row._id) === String(plan.earningId));
    earning.activeDays = plan.activeDays;
    earning.dailyRate = dailyRate;
    earning.amount = plan.activeDays * dailyRate;
    await earning.save();
  } else {
    earning = await Earning.create({
      assignment: assignment._id,
      partnerId: partner._id,
      partner: partner.name,
      vehicle: assignment.vehicleNumber,
      campaign: assignment.campaignName,
      activeDays: plan.activeDays,
      dailyRate,
      amount: plan.activeDays * dailyRate,
      status: "Pending",
    });
  }

  await addAuditLog({
    req,
    action: req ? "earning.accrued" : "earning.auto_accrued",
    entityType: "earning",
    entityId: earning._id,
    after: {
      assignmentId: assignment._id,
      activeDays: earning.activeDays,
      dailyRate,
      amount: earning.amount,
    },
  });
  return { earning, action: plan.action === "create" ? "created" : "updated" };
};

/** Nightly job: accrue every assignment that has started and has a partner rate. */
export const runAutoAccrual = async (now = new Date()) => {
  const assignments = await Assignment.find({
    status: { $in: ["Active", "Paused", "Stopped", "Completed"] },
    partnerDailyRate: { $gt: 0 },
    startDate: { $lte: now },
  });
  let changed = 0;
  for (const assignment of assignments) {
    try {
      const result = await accrueAssignment(assignment, { now });
      if (result.action !== "none") changed += 1;
    } catch (error) {
      console.error(`Auto accrual failed for assignment ${assignment._id}:`, error.message);
    }
  }
  return { checked: assignments.length, changed };
};
