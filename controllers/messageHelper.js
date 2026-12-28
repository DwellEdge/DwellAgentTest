const Customer = require("../models/Customer");
const { enrichAgents } = require("./enrichAgents");

// Saves the customer once (by mobile number). Reuses the record if it exists.
// transactionHistoryController looks the customer up by mobileNumber.
async function saveCustomer({ phone, name }) {
  const existing = await Customer.findOne({ mobileNumber: phone });
  if (existing) return existing;

  const lastCustomer = await Customer.findOne().sort({ Id: -1 });
  const nextId = lastCustomer ? lastCustomer.Id + 1 : 1001;

  return new Customer({
    Id: nextId,
    name,
    mobileNumber: phone,
    createdDateAndTime: new Date(),
  }).save();
}

// Adds mobile number, address etc. to each selected agent.
// Never throws: falls back to the agents the frontend sent.
async function getFullAgents(agents) {
  try {
    return await enrichAgents(agents || []);
  } catch (err) {
    console.error("enrichAgents failed (using raw agents):", err.message);
    return agents || [];
  }
}

module.exports = { saveCustomer, getFullAgents };