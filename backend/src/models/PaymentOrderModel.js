const mongoose = require("mongoose");

const PaymentOrderSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  razorpayOrderId: { type: String, required: true, unique: true },
  amount: { type: Number, required: true, min: 1 },
  status: {
    type: String,
    enum: ["PENDING", "PROCESSING", "COMPLETED"],
    default: "PENDING",
    required: true,
  },
}, { timestamps: true });

module.exports = mongoose.model("PaymentOrder", PaymentOrderSchema);
