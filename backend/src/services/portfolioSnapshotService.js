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
let activeHourKey = null;
let lastAttemptAt = 0;
let recordedUserIds = new Set();
const RETRY_MISSING_QUOTES_MS = 60_000;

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
  if (activeHourKey !== hourKey) {
    activeHourKey = hourKey;
    lastAttemptAt = 0;
    recordedUserIds = new Set();
  }
  if (hourKey === lastRecordedHour) return;
  if (now.getTime() - lastAttemptAt < RETRY_MISSING_QUOTES_MS) return;
  lastAttemptAt = now.getTime();

  const [users, holdings] = await Promise.all([
    UserModel.find({}).select("_id walletBalance").lean(),
    HoldingsModel.find({}).select("userId name qty avg price").lean(),
  ]);
  if (users.length === 0) {
    lastRecordedHour = hourKey;
    return;
  }

  const prices = new Map(marketData
    .filter((quote) => quote.isPaperTradeable && Number.isFinite(Number(quote.price)))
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

  const operations = users.filter((user) => !recordedUserIds.has(user._id.toString())).map((user) => {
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
  validOperations.forEach(({ updateOne }) => recordedUserIds.add(updateOne.filter.userId.toString()));
  if (users.every((user) => recordedUserIds.has(user._id.toString()))) lastRecordedHour = hourKey;
};

module.exports = { recordPortfolioSnapshots };
