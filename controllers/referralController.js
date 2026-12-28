const ReferralCommission = require("../models/ReferralCommission");

const getReferralData = async (req, res) => {
  try {
    const commissions = await ReferralCommission.find({
      referrerAgent: req.agent._id,
    })
      .populate({
        path: "referredAgent",
        select: "agentId firstName lastName",
      })
      .sort({ createdAt: -1 })
      .lean();

    const referredMembers = commissions.map((commission) => {
      const referredAgent = commission.referredAgent;

      const name = referredAgent
        ? `${referredAgent.firstName || ""} ${referredAgent.lastName || ""}`.trim()
        : commission.referredLoginId;

      return {
        agentId: referredAgent?.agentId || commission.referredLoginId,
        name,
        paymentAmount: Number(commission.paymentAmount || 0) / 100,
        commissionAmount: Number(commission.commissionAmount || 0) / 100,
        status: commission.status,
        createdAt: commission.createdAt,
      };
    });

    // Only available commissions are currently withdrawable.
    const availableCommissionPaise = commissions
      .filter((commission) => commission.status === "available")
      .reduce(
        (total, commission) =>
          total + Number(commission.commissionAmount || 0),
        0,
      );

    return res.status(200).json({
      success: true,
      totalCommission: availableCommissionPaise / 100,
      referredMembers,
    });
  } catch (error) {
    console.error("Referral dashboard error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load referral information.",
    });
  }
};

module.exports = {
  getReferralData,
};
