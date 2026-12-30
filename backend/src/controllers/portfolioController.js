const PortfolioSnapshotModel = require("../models/PortfolioSnapshotModel");

const RANGE_DAYS = {
  "1D": 1,
  "1W": 7,
  "1M": 30,
  "3M": 90,
  "1Y": 365,
};

module.exports.getPortfolioHistory = async (req, res) => {
  try {
    const range = String(req.query.range || "1M").toUpperCase();
    if (range !== "ALL" && !RANGE_DAYS[range]) {
      return res.status(400).json({ message: "Unsupported history range" });
    }

    const query = { userId: req.user.id };
    if (range !== "ALL") {
      const start = new Date();
      start.setDate(start.getDate() - RANGE_DAYS[range]);
      query.recordedAt = { $gte: start };
    }

    const snapshots = await PortfolioSnapshotModel.find(query)
      .sort({ recordedAt: -1 })
      .limit(2500)
      .select("recordedAt cashBalance holdingsValue investedValue totalValue")
      .lean();

    res.json(snapshots.reverse().map((snapshot) => ({
      time: snapshot.recordedAt,
      cashBalance: snapshot.cashBalance,
      holdingsValue: snapshot.holdingsValue,
      investedValue: snapshot.investedValue,
      totalValue: snapshot.totalValue,
    })));
  } catch (error) {
    console.error("Portfolio history error:", error.message);
    res.status(500).json({ message: "Could not load portfolio history" });
  }
};
