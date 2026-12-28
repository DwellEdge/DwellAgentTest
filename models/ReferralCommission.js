const mongoose = require("mongoose");

const referralCommissionSchema = new mongoose.Schema(
  {
    referrerAgent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Agent",
      required: true,
    },

    referrerLoginId: {
      type: String,
      required: true,
    },

    referredAgent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Agent",
      required: true,
    },

    referredLoginId: {
      type: String,
      required: true,
    },

    paymentId: {
      type: String,
      required: true,
      unique: true,
    },

    // Amounts are stored in paise.
    paymentAmount: {
      type: Number,
      required: true,
    },

    commissionRate: {
      type: Number,
      default: 10,
    },

    // Commission amount is stored in paise.
    commissionAmount: {
      type: Number,
      required: true,
    },

    status: {
      type: String,
      enum: ["pending", "available", "paid", "rejected"],
      default: "pending",
    },
  },
  {
    timestamps: true,
    collection: "ReferralCommissions",
  },
);

module.exports =
  mongoose.models.ReferralCommission ||
  mongoose.model("ReferralCommission", referralCommissionSchema);
