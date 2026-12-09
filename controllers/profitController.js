import Campaign from "../models/Campaign.js";
import Assignment from "../models/Assignment.js";
import Earning from "../models/Earning.js";
import Payment from "../models/Payment.js";
import Partner from "../models/Partner.js";
import PayoutBatch from "../models/PayoutBatch.js";
import {
  calculateCampaignProfit,
  calculatePartnerProfits,
  summarizeProfit,
  suggestPartnerDailyRate,
} from "../utils/profit.js";

const groupBy = (items, keyOf) => {
  const map = new Map();
  items.forEach((item) => {
    const key = keyOf(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  });
  return map;
};

// GET /api/profit/summary - profit of every campaign, client, partner + grand totals
export const getProfitSummary = async (req, res) => {
  try {
    const [campaigns, assignments, earnings, payments, partners, payoutBatches] =
      await Promise.all([
        Campaign.find().sort({ createdAt: -1 }).lean(),
        Assignment.find().lean(),
        Earning.find().sort({ createdAt: -1 }).lean(),
        Payment.find().sort({ date: -1, createdAt: -1 }).lean(),
        Partner.find().sort({ createdAt: -1 }).lean(),
        PayoutBatch.find().sort({ paidAt: -1, createdAt: -1 }).limit(100).lean(),
      ]);

    const assignmentsByCampaign = groupBy(assignments, (a) => String(a.campaign));
    const paymentsByCampaign = groupBy(payments, (p) => String(p.campaignId || ""));

    const rows = campaigns.map((campaign) =>
      calculateCampaignProfit({
        campaign,
        assignments: assignmentsByCampaign.get(String(campaign._id)) || [],
        earnings,
        payments: paymentsByCampaign.get(String(campaign._id)) || [],
      })
    );

    const byClientMap = groupBy(rows, (row) => row.clientName);
    const byClient = [...byClientMap.entries()].map(([clientName, items]) => ({
      clientName,
      ...summarizeProfit(items),
    }));

    const byPartner = calculatePartnerProfits({
      partners,
      campaigns,
      assignments,
      earnings,
    });

    return res.status(200).json({
      success: true,
      summary: summarizeProfit(rows),
      campaigns: rows,
      byClient,
      byPartner,
      recentPayoutBatches: payoutBatches,
      recentPayments: payments.slice(0, 50),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/profit/suggest-rate/:campaignId - suggested partner daily rate
export const getSuggestedRate = async (req, res) => {
  try {
    const campaign = await Campaign.findById(req.params.campaignId).lean();
    if (!campaign) {
      return res.status(404).json({ success: false, message: "Campaign not found" });
    }
    return res.status(200).json({ success: true, ...suggestPartnerDailyRate(campaign) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
