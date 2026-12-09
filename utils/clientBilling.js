export const calculateClientBillingSummary = (campaigns, payments) => {
  const paidByCampaign = new Map();
  let receivedAmount = 0;
  let pendingPayments = 0;

  payments.forEach((payment) => {
    const amount = Number(payment.amount || 0);
    if (payment.status === "Paid") {
      receivedAmount += amount;
      const campaignId = String(payment.campaignId || "");
      paidByCampaign.set(
        campaignId,
        (paidByCampaign.get(campaignId) || 0) + amount
      );
    } else if (payment.status === "Pending") {
      pendingPayments += amount;
    }
  });

  const totalBudget = campaigns.reduce(
    (total, campaign) => total + Number(campaign.budget || 0),
    0
  );
  const totalTax = campaigns.reduce((total, campaign) => {
    const budget = Number(campaign.budget || 0);
    const taxRate = Number(campaign.taxRate || 0);
    return total + Math.round((budget * taxRate) / 100 * 100) / 100;
  }, 0);
  const totalContractAmount = totalBudget + totalTax;
  const outstandingBalance = campaigns.reduce(
    (total, campaign) => {
      const budget = Number(campaign.budget || 0);
      const taxRate = Number(campaign.taxRate || 0);
      const taxAmount = Math.round((budget * taxRate) / 100 * 100) / 100;
      return total + Math.max(
        0,
        budget + taxAmount - (paidByCampaign.get(String(campaign._id)) || 0)
      );
    },
    0
  );

  return {
    totalBudget,
    totalTax,
    totalContractAmount,
    receivedAmount,
    pendingPayments,
    outstandingBalance,
  };
};
