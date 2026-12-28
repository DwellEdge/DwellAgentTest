
const axios = require("axios");

const MSG91_API_URL = "https://control.msg91.com/api/v5/flow";

const sendMsg91SMS = async ({
  templateId,
  mobileNumber,
  variables = {},
}) => {
  const authKey = process.env.MSG91_AUTH_KEY;

  if (!authKey) {
    throw new Error("MSG91_AUTH_KEY is not configured");
  }

  if (!templateId) {
    throw new Error("MSG91 template ID is missing");
  }

  const cleanedMobile = String(mobileNumber || "").replace(/\D/g, "");

  const recipientMobile = cleanedMobile.startsWith("91")
    ? cleanedMobile
    : `91${cleanedMobile}`;

  if (!/^91\d{10}$/.test(recipientMobile)) {
    throw new Error("Invalid Indian mobile number");
  }

  const payload = {
    template_id: templateId,
    recipients: [
      {
        mobiles: recipientMobile,
        ...variables,
      },
    ],
  };

  try {
    const response = await axios.post(MSG91_API_URL, payload, {
      headers: {
        accept: "application/json",
        authkey: authKey,
        "content-type": "application/json",
      },
      timeout: 15000,
    });

    console.log("MSG91 API response:", response.data);

    return response.data;
  } catch (error) {
    console.error(
      "MSG91 SMS error:",
      error.response?.data || error.message
    );

    throw error;
  }
};

module.exports = { sendMsg91SMS };
