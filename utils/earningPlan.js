/*
 * Decide how the partner ledger must change so that the total non-voided days
 * of an assignment equals its real active days.
 *
 *  - Paid / already-recorded days are never touched (historical rates stay).
 *  - A single Pending row is kept in sync with the remaining days.
 *  - If the partner was already paid and the ad kept running, a NEW pending row
 *    is created only for the extra days, so nobody is paid twice or left unpaid.
 */
export const planEarningAdjustment = ({ activeDays, existing = [] }) => {
  const rows = existing.filter((row) => row.status !== "Voided");
  const pending = rows.find((row) => row.status === "Pending") || null;
  const alreadyRecordedDays = rows
    .filter((row) => row !== pending)
    .reduce((total, row) => total + Number(row.activeDays || 0), 0);
  const days = Math.max(0, Number(activeDays || 0) - alreadyRecordedDays);

  if (pending) {
    if (Number(pending.activeDays) === days) return { action: "none", activeDays: days };
    return { action: "update", earningId: pending._id, activeDays: days };
  }
  if (days > 0) return { action: "create", activeDays: days };
  return { action: "none", activeDays: 0 };
};
