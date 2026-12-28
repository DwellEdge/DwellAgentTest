const express = require("express");
const router = express.Router();

const authMiddleware = require("../middleware/authMiddleware");
const {
  getReferralData,
} = require("../controllers/referralController");

router.get("/", authMiddleware, getReferralData);

module.exports = router;
