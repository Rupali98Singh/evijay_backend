import test from "node:test";
import assert from "node:assert/strict";
import { calculateClientBillingSummary } from "../utils/clientBilling.js";

test("client outstanding balance is calculated per campaign", () => {
  const summary = calculateClientBillingSummary(
    [
      { _id: "campaign-1", budget: 1000 },
      { _id: "campaign-2", budget: 500 },
    ],
    [
      { campaignId: "campaign-1", amount: 300, status: "Paid" },
      { campaignId: "campaign-2", amount: 200, status: "Paid" },
      { campaignId: "campaign-1", amount: 100, status: "Pending" },
    ]
  );

  assert.deepEqual(summary, {
    totalBudget: 1500,
    totalTax: 0,
    totalContractAmount: 1500,
    receivedAmount: 500,
    pendingPayments: 100,
    outstandingBalance: 1000,
  });
});

test("voided payments do not reduce outstanding balance and overpayments do not make it negative", () => {
  const summary = calculateClientBillingSummary(
    [{ _id: "campaign-1", budget: 100 }],
    [
      { campaignId: "campaign-1", amount: 150, status: "Paid" },
      { campaignId: "campaign-1", amount: 40, status: "Voided" },
    ]
  );

  assert.equal(summary.receivedAmount, 150);
  assert.equal(summary.outstandingBalance, 0);
});

test("campaign taxes are rounded to paise and included in outstanding balance", () => {
  const summary = calculateClientBillingSummary(
    [{ _id: "campaign-taxed", budget: 1000, taxRate: 18 }],
    [{ campaignId: "campaign-taxed", amount: 500, status: "Paid" }]
  );

  assert.equal(summary.totalTax, 180);
  assert.equal(summary.totalContractAmount, 1180);
  assert.equal(summary.outstandingBalance, 680);
});
