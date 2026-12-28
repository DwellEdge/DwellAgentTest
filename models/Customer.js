const mongoose = require("mongoose");

const customerSchema = new mongoose.Schema({
  Id: Number,
  name: String,
  mobileNumber: String,
  city: String,
  area: String,
  createdDateAndTime: {
    type: Date,
    default: Date.now,
  },
});

customerSchema.index({ city: 1 });
customerSchema.index(
  { city: 1, area: 1 },
  { collation: { locale: "en", strength: 2 } },
);

module.exports = mongoose.model(
  "Customer",
  customerSchema,
  "Customers"
);