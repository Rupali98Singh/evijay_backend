import test from "node:test";
import assert from "node:assert/strict";
import {
  getAssignmentActiveIntervals,
  getAssignmentActiveDays,
  getAssignmentEndOfDay,
} from "../utils/assignmentActivity.js";

test("assignment end dates include the full selected calendar day", () => {
  assert.equal(
    getAssignmentEndOfDay("2026-02-04").toISOString(),
    "2026-02-04T23:59:59.999Z"
  );
});

test("active days exclude paused periods and count each calendar day once", () => {
  const assignment = {
    startDate: "2026-02-01",
    endDate: "2026-02-05",
    status: "Active",
    statusHistory: [
      { status: "Active", changedAt: "2026-02-01T00:00:00.000Z" },
      { status: "Paused", changedAt: "2026-02-03T12:00:00.000Z" },
      { status: "Active", changedAt: "2026-02-04T12:00:00.000Z" },
    ],
  };

  assert.equal(
    getAssignmentActiveDays(assignment, new Date("2026-02-04T20:00:00.000Z")),
    4
  );
});

test("assignments without active history do not report payable days", () => {
  const assignment = {
    startDate: "2026-02-01",
    endDate: "2026-02-05",
    status: "Stopped",
    statusHistory: [],
  };

  assert.equal(
    getAssignmentActiveDays(assignment, new Date("2026-02-05T00:00:00.000Z")),
    0
  );
});

test("permitted GPS intervals omit paused assignment time", () => {
  const assignment = {
    startDate: "2026-02-01",
    endDate: "2026-02-05",
    status: "Active",
    statusHistory: [
      { status: "Active", changedAt: "2026-02-01T00:00:00.000Z" },
      { status: "Paused", changedAt: "2026-02-03T12:00:00.000Z" },
      { status: "Active", changedAt: "2026-02-04T12:00:00.000Z" },
    ],
  };
  const intervals = getAssignmentActiveIntervals(
    assignment,
    "2026-02-03T13:00:00.000Z",
    "2026-02-04T11:00:00.000Z"
  );

  assert.deepEqual(intervals, []);
});
