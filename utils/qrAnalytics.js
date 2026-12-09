const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const num = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

export const calculateRoiMetrics = ({
  budget = 0,
  taxRate = 0,
  scans = 0,
  uniqueScans = 0,
  leads = 0,
  couponClaims = 0,
  couponRedemptions = 0,
  manualConversions = 0,
  estimatedOrderValue = 500,
}) => {
  const preTaxBudget = num(budget);
  const tax = round2((preTaxBudget * Math.min(100, num(taxRate))) / 100);
  const totalSpend = round2(preTaxBudget + tax);
  const totalScans = Math.floor(num(scans));
  const uniqueScanCount = Math.floor(num(uniqueScans));
  const leadCount = Math.floor(num(leads));
  const claimCount = Math.floor(num(couponClaims));
  const redeemedCount = Math.floor(num(couponRedemptions));
  const manualConv = Math.floor(num(manualConversions));
  const avgOrderVal = num(estimatedOrderValue, 0);

  const totalConversions = redeemedCount + manualConv;
  const estimatedRevenue = round2(totalConversions * avgOrderVal);
  const netReturn = round2(estimatedRevenue - totalSpend);
  const roiPercent = totalSpend > 0 ? round2((netReturn / totalSpend) * 100) : 0;
  const roas = totalSpend > 0 ? round2(estimatedRevenue / totalSpend) : 0;
  const costPerScan = totalScans > 0 ? round2(totalSpend / totalScans) : 0;
  const costPerLead = leadCount > 0 ? round2(totalSpend / leadCount) : 0;
  const costPerConversion =
    totalConversions > 0 ? round2(totalSpend / totalConversions) : 0;
  const scanToLeadRate =
    totalScans > 0 ? round2((leadCount / totalScans) * 100) : 0;
  const conversionRate =
    totalScans > 0 ? round2((totalConversions / totalScans) * 100) : 0;

  return {
    budget: preTaxBudget,
    tax,
    totalSpend,
    totalScans,
    uniqueScans: uniqueScanCount,
    leads: leadCount,
    couponClaims: claimCount,
    couponRedemptions: redeemedCount,
    manualConversions: manualConv,
    totalConversions,
    estimatedOrderValue: avgOrderVal,
    estimatedRevenue,
    netReturn,
    roiPercent,
    roas,
    costPerScan,
    costPerLead,
    costPerConversion,
    scanToLeadRate,
    conversionRate,
  };
};

export const buildCampaignQrReport = (
  campaign,
  events = [],
  reach = { distanceKm: 0, estimatedImpressions: 0, cpm: 0 }
) => {
  const scans = events.filter((e) => e.eventType === "scan");
  const leads = events.filter((e) => e.eventType === "lead");
  const couponClaims = events.filter((e) => e.eventType === "coupon_claim");
  const websiteClicks = events.filter((e) => e.eventType === "website_click");
  const directRedemptions = events.filter((e) => e.eventType === "coupon_redeem");
  const redeemedLeads = events.filter(
    (e) => (e.eventType === "lead" || e.eventType === "coupon_claim") && e.redeemed
  );

  const uniqueVisitors = new Set(
    scans.map((e) => e.visitorHash).filter(Boolean)
  );

  const trackedOrderRevenue = [...directRedemptions, ...redeemedLeads].reduce(
    (sum, item) => sum + num(item.orderValue, 0),
    0
  );
  const redemptionCount = directRedemptions.length + redeemedLeads.length;

  const dailyMap = new Map();
  const deviceCounts = { Mobile: 0, Desktop: 0, Tablet: 0, Other: 0 };
  const vehicleCounts = new Map();

  scans.forEach((event) => {
    const dayKey = new Date(event.createdAt || Date.now()).toISOString().slice(0, 10);
    if (!dailyMap.has(dayKey)) {
      dailyMap.set(dayKey, { date: dayKey, scans: 0, leads: 0, clicks: 0 });
    }
    dailyMap.get(dayKey).scans += 1;

    const device = deviceCounts[event.deviceType] !== undefined ? event.deviceType : "Other";
    deviceCounts[device] += 1;

    if (event.vehicleNumber) {
      vehicleCounts.set(
        event.vehicleNumber,
        (vehicleCounts.get(event.vehicleNumber) || 0) + 1
      );
    }
  });

  leads.forEach((event) => {
    const dayKey = new Date(event.createdAt || Date.now()).toISOString().slice(0, 10);
    if (!dailyMap.has(dayKey)) {
      dailyMap.set(dayKey, { date: dayKey, scans: 0, leads: 0, clicks: 0 });
    }
    dailyMap.get(dayKey).leads += 1;
  });

  websiteClicks.forEach((event) => {
    const dayKey = new Date(event.createdAt || Date.now()).toISOString().slice(0, 10);
    if (!dailyMap.has(dayKey)) {
      dailyMap.set(dayKey, { date: dayKey, scans: 0, leads: 0, clicks: 0 });
    }
    dailyMap.get(dayKey).clicks += 1;
  });

  const roi = calculateRoiMetrics({
    budget: campaign.budget,
    taxRate: campaign.taxRate,
    scans: scans.length,
    uniqueScans: uniqueVisitors.size || scans.length,
    leads: leads.length,
    couponClaims: couponClaims.length,
    couponRedemptions: redemptionCount,
    manualConversions: campaign.manualConversions || 0,
    estimatedOrderValue: campaign.estimatedOrderValue ?? 500,
  });

  // Prefer actual recorded order values when available, otherwise use estimatedOrderValue * conversions.
  const actualOrEstimatedRevenue =
    trackedOrderRevenue > 0
      ? round2(
          trackedOrderRevenue +
            num(campaign.manualConversions, 0) * num(campaign.estimatedOrderValue, 500)
        )
      : roi.estimatedRevenue;
  const netReturn = round2(actualOrEstimatedRevenue - roi.totalSpend);
  const roiPercent =
    roi.totalSpend > 0 ? round2((netReturn / roi.totalSpend) * 100) : 0;
  const roas =
    roi.totalSpend > 0 ? round2(actualOrEstimatedRevenue / roi.totalSpend) : 0;

  return {
    campaignId: String(campaign._id),
    campaignName: campaign.campaignName,
    clientName: campaign.clientName,
    status: campaign.status,
    city: campaign.city || "",
    qrCode: campaign.qrCode || "",
    destinationUrl: campaign.destinationUrl || "",
    promoCode: campaign.promoCode || "",
    offerTitle: campaign.offerTitle || "",
    scanLandingMode: campaign.scanLandingMode || "landing",
    websiteClicks: websiteClicks.length,
    distanceKm: reach.distanceKm || 0,
    estimatedImpressions: reach.estimatedImpressions || 0,
    cpm: reach.cpm || 0,
    ...roi,
    estimatedRevenue: actualOrEstimatedRevenue,
    netReturn,
    roiPercent,
    roas,
    dailyTrend: [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    deviceBreakdown: Object.entries(deviceCounts).map(([device, count]) => ({
      device,
      count,
    })),
    vehicleBreakdown: [...vehicleCounts.entries()]
      .map(([vehicleNumber, count]) => ({ vehicleNumber, count }))
      .sort((a, b) => b.count - a.count),
  };
};
