const crypto = require("crypto");
const {
  saveCustomer,
  getFullAgents,
} = require("./messageHelper");
const { sendMsg91SMS } = require("../services/msg91Service");
const TransactionHistory = require("../models/TransactionHistory");

// Lazy-load Razorpay so the server doesn't crash if the dependency
// isn't installed yet.
let Razorpay;
try {
  Razorpay = require("razorpay");
} catch (e) {
  Razorpay = null;
}

const makeRazorpayInstance = () => {
  if (!Razorpay) return null;
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
};

// Create an order for the given amount (in INR)
const createOrder = async (req, res) => {
  const client = makeRazorpayInstance();
  if (!client) {
    return res.status(500).json({
      success: false,
      message:
        "Server misconfiguration: missing 'razorpay' dependency. Run 'npm install razorpay' in the server root and restart.",
    });
  }

  try {
    const { amount, currency = "INR", receipt } = req.body;
    if (!amount || amount <= 0) {
      return res.status(400).json({ success: false, message: "Invalid amount" });
    }

    const options = {
      amount: Math.round(amount * 100), // paise
      currency,
      receipt: receipt || `txn_${Date.now()}`,
      payment_capture: 1,
    };

    const order = await client.orders.create(options);
    res.json({ success: true, order });
  } catch (err) {
    console.error("Razorpay createOrder error", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// Verify the payment signature, save the customer, and return the full
// agent details so the frontend can show them. SMS/WhatsApp is optional.
const verifyPayment = async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      phone,
      name,
      agents,
      city,
      area,
      amountReceived,
    } = req.body;

    if (!phone || phone.length !== 10 || isNaN(phone)) {
      return res.status(400).json({ success: false, message: "Invalid phone number" });
    }

    const expected = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (expected !== razorpay_signature) {
      return res.status(400).json({ success: false, message: "Payment verification failed" });
    }

    // Payment is verified from here on. Nothing below may fail the response.
    const [, fullAgents] = await Promise.all([
      saveCustomer({ phone, name }).catch((saveError) => {
        console.error("saveCustomer failed (ignored):", saveError.message);
        return null;
      }),
      getFullAgents(agents),
    ]);

    const agentSelections = (agents || []).map((agent) => ({
      agentId: agent.agentId || agent._id,
      propertyTypeId: agent.propertyTypeId || "",
      propertyType: agent.propertyTypeName || "",
    }));
    const propertyTypeSummary = [...new Set(
      agentSelections.map((selection) => selection.propertyType).filter(Boolean),
    )].join(", ");

    await TransactionHistory.findOneAndUpdate(
      { transactionId: razorpay_payment_id },
      {
        $setOnInsert: {
          transactionId: razorpay_payment_id,
          city: String(city || "").split(",")[0].trim(),
          area,
          propertyType: propertyTypeSummary,
          agentSelections,
          noOfAgentsSelected: agentSelections.length,
          agentIds: agentSelections.map((selection) => selection.agentId),
          mobileNumber: phone,
          amountReceived,
        },
      },
      { upsert: true, returnDocument: "after" },
    );

    res.json({ success: true, agents: fullAgents });

    // Send selected-agent contact details through MSG91.
    if (process.env.MSG91_CUSTOMER_TEMPLATE_ID) {
      const smsTasks = (fullAgents || []).map((agent) => {
        const agentName = [
          agent.firstName,
          agent.lastName,
        ].filter(Boolean).join(" ").trim();

        const agentMobile = String(agent.mobileNumber || "")
          .replace(/\D/g, "")
          .slice(-10);

        if (!agentName || !/^\d{10}$/.test(agentMobile)) {
          console.warn("Skipping customer SMS for an agent with incomplete contact details.");
          return Promise.resolve();
        }

        return sendMsg91SMS({
          templateId: process.env.MSG91_CUSTOMER_TEMPLATE_ID,
          mobileNumber: phone,
          variables: {
            VAR1: agentName.slice(0, 40),
            VAR2: agentMobile,
          },
        }).catch((smsError) => {
          console.error("MSG91 customer SMS failed:", smsError.message);
        });
      });

      Promise.all(smsTasks).catch((smsError) => {
        console.error("MSG91 customer notification error:", smsError.message);
      });
    } else {
      console.error("MSG91_CUSTOMER_TEMPLATE_ID is not configured.");
    }
  } catch (err) {
    console.error("verifyPayment error", err);
    res.status(500).json({ success: false, message: err.message });
  }
};

// Verify webhook signature (if configured in Razorpay dashboard)
const verifyWebhook = (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  const signature = req.headers["x-razorpay-signature"];
  const body = req.rawBody || JSON.stringify(req.body);

  const expected = crypto
    .createHmac("sha256", secret || "")
    .update(body)
    .digest("hex");

  if (signature === expected) {
    res.json({ success: true });
  } else {
    res.status(400).json({ success: false, message: "Invalid signature" });
  }
};

module.exports = { createOrder, verifyPayment, verifyWebhook };