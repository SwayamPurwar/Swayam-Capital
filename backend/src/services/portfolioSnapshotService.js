const HoldingsModel = require("../models/HoldingsModel");
const UserModel = require("../models/UserModel");
const PortfolioSnapshotModel = require("../models/PortfolioSnapshotModel");

const indiaClock = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

let lastRecordedHour = null;

const isMarketHoursInIndia = (date) => {
  const parts = Object.fromEntries(indiaClock.formatToParts(date).map(({ type, value }) => [type, value]));
  if (parts.weekday === "Sat" || parts.weekday === "Sun") return false;

  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  const minuteOfDay = (hour * 60) + minute;
  return minuteOfDay >= 9 * 60 + 15 && minuteOfDay <= 15 * 60 + 30;
};

const recordPortfolioSnapshots = async (marketData) => {
  const now = new Date();
  if (!isMarketHoursInIndia(now)) return;

  const recordedAt = new Date(now);
  recordedAt.setMinutes(0, 0, 0);
  const hourKey = recordedAt.toISOString();
  if (hourKey === lastRecordedHour) return;

  const [users, holdings] = await Promise.all([
    UserModel.find({}).select("_id walletBalance").lean(),
    HoldingsModel.find({}).select("userId name qty avg price").lean(),
  ]);
  if (users.length === 0) {
    lastRecordedHour = hourKey;
    return;
  }

  const prices = new Map(marketData
    .filter((quote) => quote.isTradable && Number.isFinite(Number(quote.price)))
    .map((quote) => [quote.name, Number(quote.price)]));
  const holdingsByUser = new Map();
  for (const holding of holdings) {
    const key = holding.userId.toString();
    const userHoldings = holdingsByUser.get(key) || { value: 0, invested: 0 };
    const quantity = Number(holding.qty) || 0;
    const averagePrice = Number(holding.avg) || 0;
    const currentPrice = prices.get(holding.name);
    if (currentPrice === undefined) {
      userHoldings.missingPrice = true;
    } else {
      userHoldings.value += currentPrice * quantity;
    }
    userHoldings.invested += averagePrice * quantity;
    holdingsByUser.set(key, userHoldings);
  }

  const operations = users.map((user) => {
    const cashBalance = Math.max(0, Number(user.walletBalance) || 0);
    const portfolio = holdingsByUser.get(user._id.toString()) || { value: 0, invested: 0 };
    if (portfolio.missingPrice) return null;
    return {
      updateOne: {
        filter: { userId: user._id, recordedAt },
        update: { $set: {
          cashBalance,
          holdingsValue: portfolio.value,
          investedValue: portfolio.invested,
          totalValue: cashBalance + portfolio.value,
        } },
        upsert: true,
      },
    };
  });

  const validOperations = operations.filter(Boolean);
  if (!validOperations.length) return;
  await PortfolioSnapshotModel.bulkWrite(validOperations, { ordered: false });
  lastRecordedHour = hourKey;
};

module.exports = { recordPortfolioSnapshots };
