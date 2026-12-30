const mongoose = require("mongoose");

const PortfolioSnapshotSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  recordedAt: { type: Date, required: true },
  cashBalance: { type: Number, required: true, min: 0 },
  holdingsValue: { type: Number, required: true, min: 0 },
  investedValue: { type: Number, required: true, min: 0 },
  totalValue: { type: Number, required: true, min: 0 },
}, { timestamps: true });

PortfolioSnapshotSchema.index({ userId: 1, recordedAt: 1 }, { unique: true });

module.exports = mongoose.model("PortfolioSnapshot", PortfolioSnapshotSchema);
