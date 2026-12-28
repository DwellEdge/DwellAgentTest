const Agent = require("../models/Agent");
const PropertyDetails = require("../models/PropertyDetails");
const { buildCityMatch } = require("../services/locationService");
const LOCATION_COLLATION = { locale: "en", strength: 2 };

// P01=Rent, P02=Lease, P03=Sale
const purposeMap = {
  P01: "Rent",
  P02: "Lease",
  P03: "Sale",
};

const createAgent = async (req, res) => {
  try {
    const agent = await Agent.create(req.body);
    res.status(201).json({ success: true, data: agent });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const normalizePurpose = (value) => {
  if (!value) return null;
  const text = String(value).trim();

  if (["Rent", "Lease", "Sale"].includes(text)) return text;
  if (text === "P01") return "Rent";
  if (text === "P02") return "Lease";
  if (text === "P03") return "Sale";
  return null;
};

const getAgents = async (req, res) => {
  try {
    const city = req.query.city?.trim();
    const area = req.query.area?.trim();
    const propertyTypeId = req.query.propertyTypeId?.trim();
    const minBudget = req.query.minBudget ? Number(req.query.minBudget) : null;
    const maxBudget = req.query.maxBudget ? Number(req.query.maxBudget) : null;

    if (!city || !area) {
      return res.json([]);
    }

    if (
      (minBudget !== null && !Number.isFinite(minBudget)) ||
      (maxBudget !== null && !Number.isFinite(maxBudget)) ||
      (minBudget !== null && maxBudget !== null && minBudget > maxBudget)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid budget range",
      });
    }

    const purpose = normalizePurpose(propertyTypeId) || purposeMap[propertyTypeId] || null;

    const filter = {
      city: buildCityMatch(city),
      area,
      expiryDate: { $gt: new Date() },
    };

    if (purpose) {
      filter.propertyAvailableFor = purpose;
    }

    if (minBudget !== null || maxBudget !== null) {
      filter.propertyCost = {};
      if (minBudget !== null && !Number.isNaN(minBudget)) {
        filter.propertyCost.$gte = minBudget;
      }
      if (maxBudget !== null && !Number.isNaN(maxBudget)) {
        filter.propertyCost.$lte = maxBudget;
      }
    }

    const [properties, cityAgents] = await Promise.all([
      PropertyDetails.find(filter).collation(LOCATION_COLLATION).select("agentId").lean(),
      Agent.find({ city: buildCityMatch(city), area }).collation(LOCATION_COLLATION).lean(),
    ]);

    const agentCountMap = new Map();
    properties.forEach((prop) => {
      const id = String(prop.agentId || "").trim();
      if (!id) return;
      agentCountMap.set(id, (agentCountMap.get(id) || 0) + 1);
    });

    const cityAgentIds = cityAgents.map((agent) => agent.agentId).filter(Boolean);
    const agentsWithoutAreaListings = cityAgentIds.filter(
      (agentId) => (agentCountMap.get(agentId) || 0) === 0,
    );

    if (agentsWithoutAreaListings.length) {
      const fallbackFilter = {
        agentId: { $in: agentsWithoutAreaListings },
      };

      if (purpose) {
        fallbackFilter.propertyAvailableFor = purpose;
      }

      if (minBudget !== null || maxBudget !== null) {
        fallbackFilter.propertyCost = {};
        if (minBudget !== null) fallbackFilter.propertyCost.$gte = minBudget;
        if (maxBudget !== null) fallbackFilter.propertyCost.$lte = maxBudget;
      }

      const fallbackProperties = await PropertyDetails.find(fallbackFilter)
        .select("agentId")
        .lean();

      fallbackProperties.forEach((prop) => {
        const id = String(prop.agentId || "").trim();
        if (!id) return;
        agentCountMap.set(id, (agentCountMap.get(id) || 0) + 1);
      });
    }

    const listingAgentIds = [...agentCountMap.keys()];
    const listingAgents = listingAgentIds.length
      ? await Agent.find({ agentId: { $in: listingAgentIds } }).lean()
      : [];
    const agentsById = new Map(
      [...cityAgents, ...listingAgents].map((agent) => [agent.agentId, agent]),
    );

    const result = [...agentsById.values()].map((agent) => ({
      _id: agent._id,
      agentId: agent.agentId,
      firstName: agent.firstName,
      lastName: agent.lastName,
      area: agent.area || area,
      city: agent.city || city,
      filteredCount: agentCountMap.get(agent.agentId) || 0,
      filteredPropertyType: purpose,
    }));

    res.json(result);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

module.exports = { getAgents, createAgent };