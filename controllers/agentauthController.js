const Agent = require("../models/Agent");
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const { sendMsg91SMS } = require("../services/msg91Service");
const sendWelcomeEmail = require("../services/emailService");
const { sendPasswordResetOtpEmail } = require("../services/emailService");
const ReferralCommission = require("../models/ReferralCommission");
const Razorpay = require("razorpay");
const jwt = require("jsonwebtoken");

// Initialize Razorpay only when the server credentials are available.
const getRazorpayClient = () => {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    throw new Error("Razorpay server credentials are not configured");
  }

  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
};

// Create a Razorpay order for agent registration.
// The amount is decided by the backend, not the frontend.
const createRegistrationOrder = async (req, res) => {
  try {
    const { planId } = req.body;

    const amount = registrationPlanAmounts[planId];

    if (amount === undefined) {
      return res.status(400).json({
        success: false,
        message: "Invalid registration plan",
      });
    }

    const razorpay = getRazorpayClient();

    const order = await razorpay.orders.create({
      amount: Math.round(amount * 100),
      currency: "INR",
      receipt: `agent-reg-${Date.now()}`,
      notes: {
        purpose: "agent_registration",
        planId,
      },
    });

    return res.status(201).json({
      success: true,
      message: "Registration payment order created",
      order,
    });
  } catch (error) {
    console.error("Registration order creation error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create registration payment order",
    });
  }
};

// Registration prices in INR.
// Keep these plan IDs aligned with AgentRegister.jsx.
const registrationPlanAmounts = {
  yearly: 1,
  twoYear: 2,
  threeYear: 3,
};

// Verify the Razorpay signature and confirm the captured payment.
const verifyRegistrationPayment = async ({
  razorpay_order_id,
  razorpay_payment_id,
  razorpay_signature,
  planId,
}) => {
  const expectedAmount = registrationPlanAmounts[planId];

  if (expectedAmount === undefined) {
    throw new Error("Invalid registration plan");
  }

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    throw new Error("Payment verification details are missing");
  }

  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) {
    throw new Error("Razorpay secret is not configured");
  }

  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest("hex");

  const received = Buffer.from(razorpay_signature, "hex");
  const expected = Buffer.from(expectedSignature, "hex");

  if (
    received.length !== expected.length ||
    !crypto.timingSafeEqual(received, expected)
  ) {
    throw new Error("Razorpay payment signature verification failed");
  }

  const razorpay = getRazorpayClient();

  // Verify the order and payment directly with Razorpay.
  const [order, payment] = await Promise.all([
    razorpay.orders.fetch(razorpay_order_id),
    razorpay.payments.fetch(razorpay_payment_id),
  ]);

  const expectedAmountPaise = Math.round(expectedAmount * 100);

  if (
    order.amount !== expectedAmountPaise ||
    order.currency !== "INR" ||
    payment.amount !== expectedAmountPaise ||
    payment.currency !== "INR" ||
    payment.order_id !== razorpay_order_id ||
    payment.status !== "captured"
  ) {
    throw new Error("Payment amount, currency, or payment status is invalid");
  }

  return {
    paymentId: razorpay_payment_id,
    paymentAmountPaise: expectedAmountPaise,
  };
};

const sanitize = (str) => {
  if (typeof str !== "string") return "";
  return str.replace(
    /(['";\\]|--|\b(SELECT|INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|EXEC|UNION|OR|AND)\b)/gi,
    "",
  );
};

const isValidEmail = (email) => {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
};

const getNextAgentId = async () => {
  const result = await Agent.aggregate([
    { $match: { agentId: { $regex: /^A\d+$/ } } },
    {
      $project: {
        number: {
          $toInt: {
            $substrCP: [
              "$agentId",
              1,
              { $subtract: [{ $strLenCP: "$agentId" }, 1] },
            ],
          },
        },
      },
    },
    { $sort: { number: -1 } },
    { $limit: 1 },
  ]);

  const nextNumber = result.length ? result[0].number + 1 : 1;
  return `A${String(nextNumber).padStart(2, "0")}`;
};

// Register an agent only after a valid, captured registration payment.
const registerAgent = async (req, res) => {
  let agentCreated = false;

  try {
    const {
      firstName,
      lastName,
      email,
      mobileNumber,
      officeAddress,
      homeAddress,
      password,
      referral,
      planId,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    // Validate registration fields before processing payment verification.
    const cleanFirstName = sanitize(firstName?.trim() || "");
    const cleanLastName = sanitize(lastName?.trim() || "");
    const cleanEmail = email?.toLowerCase().trim() || "";
    const cleanMobile = mobileNumber?.trim() || "";
    const cleanOffice = sanitize(officeAddress?.trim() || "");
    const cleanHome = sanitize(homeAddress?.trim() || "");
    const cleanReferral = referral?.trim() || "";

    if (!cleanFirstName || !cleanLastName) {
      return res.status(400).json({
        success: false,
        message: "Agent name is required",
      });
    }

    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: "Invalid email format",
      });
    }

    if (!/^\d{10}$/.test(cleanMobile)) {
      return res.status(400).json({
        success: false,
        message: "Phone number must be exactly 10 digits",
      });
    }

    if (!cleanOffice || !cleanHome) {
      return res.status(400).json({
        success: false,
        message: "Office address and home address are required",
      });
    }

    if (!req.files?.photo?.[0]) {
      return res.status(400).json({
        success: false,
        message: "Agent photo is required",
      });
    }

    if (!req.files?.idDocument?.[0]) {
      return res.status(400).json({
        success: false,
        message: "ID document is required",
      });
    }

    if (!password || password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters",
      });
    }

    const existing = await Agent.findOne({ email: cleanEmail });

    if (existing) {
      return res.status(400).json({
        success: false,
        message: "Email already registered",
      });
    }

    // Find Agent A before creating Agent B.
    let referringAgent = null;
    let referredBy = null;

    if (cleanReferral) {
      referringAgent = await Agent.findOne({
        loginId: cleanReferral,
      });

      if (!referringAgent) {
        return res.status(400).json({
          success: false,
          message:
            "Referral not found. Please enter a valid referral login ID.",
        });
      }

      referredBy = {
        agentId: referringAgent.agentId,
        loginId: referringAgent.loginId,
        name: `${referringAgent.firstName} ${referringAgent.lastName}`,
      };
    }

    // Verify payment with Razorpay before creating Agent B.
    const verifiedPayment = await verifyRegistrationPayment({
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      planId,
    });

    // Prevent registering the same successful payment twice.
    const existingPaymentCommission = await ReferralCommission.findOne({
      paymentId: verifiedPayment.paymentId,
    });

    if (existingPaymentCommission) {
      return res.status(409).json({
        success: false,
        message: "This payment has already been used for a registration.",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const photo = req.files.photo[0].filename;
    const idDocument = req.files.idDocument[0].filename;

    let agentId = await getNextAgentId();
    let loginId = `${cleanFirstName}${agentId}`;

    const buildPayload = () => ({
      agentId,
      firstName: cleanFirstName,
      lastName: cleanLastName,
      email: cleanEmail,
      mobileNumber: cleanMobile,
      officeAddress: cleanOffice,
      homeAddress: cleanHome,
      address: cleanOffice,
      photo,
      idDocument,
      password: hashedPassword,
      loginId,
      referredBy,
    });

    // Create Agent B.
    const maxRetries = 3;
    let agent;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        agent = await Agent.create(buildPayload());
        agentCreated = true;
        break;
      } catch (createError) {
        if (
          createError.code === 11000 &&
          createError.keyPattern?.agentId &&
          attempt < maxRetries
        ) {
          agentId = await getNextAgentId();
          loginId = `${cleanFirstName}${agentId}`;
          continue;
        }

        throw createError;
      }
    }

    if (!agent) {
      throw new Error("Agent registration could not be completed");
    }

    // Create Agent A's 10% commission only after Agent B exists.
    if (referringAgent) {
      const commissionAmountPaise = Math.round(
        (verifiedPayment.paymentAmountPaise * 10) / 100,
      );

      try {
        await ReferralCommission.create({
          referrerAgent: referringAgent._id,
          referrerLoginId: referringAgent.loginId,
          referredAgent: agent._id,
          referredLoginId: agent.loginId,
          paymentId: verifiedPayment.paymentId,
          paymentAmount: verifiedPayment.paymentAmountPaise,
          commissionRate: 10,
          commissionAmount: commissionAmountPaise,
          status: "available",
        });

        console.log(
          `Referral commission recorded: ${commissionAmountPaise} paise for ${referringAgent.loginId}`,
        );
      } catch (commissionError) {
        // Do not report registration failure after Agent B has been created.
        // This error must be monitored and reconciled before production use.
        console.error(
          "Referral commission creation error:",
          commissionError.message,
        );
      }
    }

    // Return successful registration.
    res.status(201).json({
      success: true,
      message: "Agent registered successfully",
      data: agent,
      referralCommissionCreated: Boolean(referringAgent),
    });

    // Send welcome email in the background.
    sendWelcomeEmail(agent)
      .then(() => console.log("Welcome email sent."))
      .catch((emailError) => console.error("Email Error:", emailError.message));

    // Send welcome SMS through MSG91 in the background.
    if (process.env.MSG91_AGENT_TEMPLATE_ID) {
      sendMsg91SMS({
        templateId: process.env.MSG91_AGENT_TEMPLATE_ID,
        mobileNumber: cleanMobile,
        variables: {
          VAR1: String(loginId),
          VAR2: String(cleanMobile),
        },
      })
        .then(() => console.log("Agent welcome SMS sent through MSG91."))
        .catch((smsError) =>
          console.error("MSG91 agent SMS failed:", smsError.message)
        );
    } else {
      console.error("MSG91_AGENT_TEMPLATE_ID is not configured.");
    }
  } catch (error) {
    console.error("Register error:", error.message);

    if (agentCreated) {
      // Agent B already exists. Do not imply that registration failed.
      return res.status(201).json({
        success: true,
        message: "Agent registered, but a follow-up operation needs attention.",
      });
    }

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Registration failed due to an ID or payment conflict.",
      });
    }

    return res.status(400).json({
      success: false,
      message: error.message || "Agent registration failed",
    });
  }
};

const loginAgent = async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Username and Password are required",
      });
    }

    const cleanUsername = username.trim();

    const agent = await Agent.findOne({
      $or: [
        { email: cleanUsername.toLowerCase() },
        { loginId: { $regex: `^${cleanUsername}$`, $options: "i" } },
      ],
    });

    if (!agent) {
      return res.status(401).json({
        success: false,
        message: "Invalid Username or Password",
      });
    }

    if (!agent.password) {
      return res.status(401).json({
        success: false,
        message: "This account was not registered through the portal",
      });
    }

    const isMatch = await bcrypt.compare(password, agent.password);

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid Username or Password",
      });
    }

    const { password: _, ...agentData } = agent.toObject();

    // Generate secure JWT token
    if (!process.env.JWT_SECRET) {
      throw new Error("JWT_SECRET is not configured");
    }

    const token = jwt.sign(
      {
        sub: String(agent._id),
        agentId: agent.agentId,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "7d",
      },
    );

    return res.status(200).json({
      success: true,
      message: "Login Successful",
      token,
      agent: agentData,
    });
  } catch (error) {
    console.error("Login Error:", error.message);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Email is required",
      });
    }

    const agent = await Agent.findOne({
      email: email.toLowerCase().trim(),
    });

    if (!agent) {
      return res.status(404).json({
        success: false,
        message: "No account found with this email",
      });
    }

    const otp = String(crypto.randomInt(10000, 99999));
    const otpExpiry = new Date(Date.now() + 5 * 60 * 1000);

    agent.otp = otp;
    agent.otpExpiry = otpExpiry;
    await agent.save();

    try {
      await sendPasswordResetOtpEmail({ email: agent.email, otp });
      console.log(`OTP email sent to ${agent.email}`);
    } catch (mailError) {
      console.error("Password reset email error:", mailError.message);
    }

    return res.json({
      success: true,
      message: "OTP sent to your email",
    });
  } catch (error) {
    console.error("Forgot password error:", error.message);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const verifyOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({
        success: false,
        message: "Email and OTP are required",
      });
    }

    const agent = await Agent.findOne({
      email: email.toLowerCase().trim(),
    });

    if (!agent) {
      return res.status(404).json({
        success: false,
        message: "No account found with this email",
      });
    }

    if (
      !agent.otp ||
      agent.otp !== otp ||
      !agent.otpExpiry ||
      new Date(agent.otpExpiry) < new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: "OTP is invalid or expired",
      });
    }

    return res.json({
      success: true,
      message: "OTP verified successfully",
    });
  } catch (error) {
    console.error("Verify OTP error:", error.message);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;

    if (!email || !otp || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Email, OTP, and new password are required",
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters",
      });
    }

    const agent = await Agent.findOne({
      email: email.toLowerCase().trim(),
    });

    if (!agent) {
      return res.status(404).json({
        success: false,
        message: "No account found with this email",
      });
    }

    if (
      !agent.otp ||
      agent.otp !== otp ||
      !agent.otpExpiry ||
      new Date(agent.otpExpiry) < new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: "OTP is invalid or expired",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    agent.password = hashedPassword;
    agent.otp = undefined;
    agent.otpExpiry = undefined;

    await agent.save();

    return res.json({
      success: true,
      message: "Password updated successfully",
    });
  } catch (error) {
    console.error("Reset password error:", error.message);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

module.exports = {
  createRegistrationOrder,
  registerAgent,
  loginAgent,
  forgotPassword,
  verifyOtp,
  resetPassword,
};
