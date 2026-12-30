const YahooFinance = require("yahoo-finance2").default;
const yahooFinance = new YahooFinance();
const mongoose = require("mongoose");

const OrdersModel = require("../models/OrdersModel");
const HoldingsModel = require("../models/HoldingsModel");
const UserModel = require("../models/UserModel");
const { recordPortfolioSnapshots } = require("../services/portfolioSnapshotService");
const { isPaperTrading } = require("../config/tradingMode");

// ==========================================
// TELEGRAM HTTP API HELPER (FREE ALERTS)
// ==========================================
async function sendTelegramAlert(chatId, message) {
  try {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token || !chatId) return;

    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        parse_mode: 'HTML' // Allows us to use <b>bold</b> and <i>italics</i>
      })
    });

    if (response.ok) {
      console.log(`✅ Telegram alert sent to Chat ID: ${chatId}`);
    } else {
      const errData = await response.json();
      console.error("❌ Telegram failed:", errData.description);
    }
  } catch (error) {
    console.error("❌ Telegram request error:", error.message);
  }
}


// Base list of popular stocks to show by default
const BASE_SYMBOLS = [
  "^NSEI", "^BSESN", "RELIANCE.NS", "TCS.NS", "HDFCBANK.NS", "INFY.NS",
  "ICICIBANK.NS", "HINDUNILVR.NS", "ITC.NS", "SBIN.NS", "BHARTIARTL.NS",
  "KOTAKBANK.NS", "LTIM.NS", "JIOFIN.NS", "LT.NS", "AXISBANK.NS",
  "BAJFINANCE.NS", "MARUTI.NS", "ASIANPAINT.NS", "HCLTECH.NS", "TITAN.NS",
  "SUNPHARMA.NS", "ULTRACEMCO.NS", "TATAMOTORS.NS", "NTPC.NS", "ONGC.NS",
  "POWERGRID.NS", "WIPRO.NS", "M&M.NS", "JSWSTEEL.NS", "ADANIENT.NS",
  "ADANIPORTS.NS",
];

let dynamicSymbols = [];
let marketData = [];

const toYahooSymbol = (symbol) => (symbol.startsWith("^") || symbol.includes(".")) ? symbol : `${symbol}.NS`;
const MAX_PAPER_QUOTE_AGE_MS = 15 * 60 * 1000;

const getQuoteMetadata = (stock) => {
  const quoteTime = stock.regularMarketTime instanceof Date
    ? stock.regularMarketTime
    : new Date(stock.regularMarketTime || 0);
  const quoteAgeMs = Date.now() - quoteTime.getTime();
  const reportedDelay = typeof stock.exchangeDataDelayedBy === "number"
    ? stock.exchangeDataDelayedBy
    : null;
  const hasKnownZeroDelay = reportedDelay === 0;
  const sourceName = stock.quoteSourceName || "Yahoo Finance";
  const sourceReportsDelay = /delay/i.test(sourceName);
  const hasFreshTimestamp = Number.isFinite(quoteTime.getTime()) && quoteAgeMs >= -5000 && quoteAgeMs <= 60_000;
  const isPaperTradeable = stock.marketState === "REGULAR" &&
    Number.isFinite(stock.regularMarketPrice) && stock.regularMarketPrice > 0 &&
    (reportedDelay === null || reportedDelay <= 15) &&
    Number.isFinite(quoteAgeMs) && quoteAgeMs >= -5000 && quoteAgeMs <= MAX_PAPER_QUOTE_AGE_MS;
  // Yahoo Finance is display-only here; even a fresh quote is not an execution feed.
  const isTradable = false;
  let quoteStatus = "Quote is not verified for execution";

  if (stock.marketState && stock.marketState !== "REGULAR") {
    quoteStatus = stock.marketState === "CLOSED" ? "Market closed" : "Outside regular session";
  } else if ((reportedDelay !== null && reportedDelay > 0) || sourceReportsDelay) {
    quoteStatus = reportedDelay !== null && reportedDelay > 0
      ? `Provider reports ${reportedDelay} minute delay`
      : `Provider reports delayed data (${sourceName})`;
  } else if (isPaperTradeable && quoteAgeMs > 60_000) {
    quoteStatus = "Delayed quote; paper trading only";
  } else if (!hasFreshTimestamp) {
    quoteStatus = "Quote timestamp is stale or unavailable";
  } else if (!hasKnownZeroDelay) {
    quoteStatus = "Provider delay is unknown";
  } else {
    quoteStatus = "Informational quote only; no execution-grade feed is connected";
  }

  return {
    quoteTime: Number.isFinite(quoteTime.getTime()) ? quoteTime.toISOString() : null,
    quoteAgeSeconds: Number.isFinite(quoteAgeMs) ? Math.max(0, Math.floor(quoteAgeMs / 1000)) : null,
    reportedDelayMinutes: reportedDelay,
    quoteSource: sourceName,
    marketState: stock.marketState || "UNKNOWN",
    isTradable,
    isPaperTradeable,
    quoteStatus,
  };
};

const isQuoteUsableForPaperTrading = (quote) => {
  if (!quote?.isPaperTradeable || !quote.quoteTime) return false;
  const quoteAgeMs = Date.now() - new Date(quote.quoteTime).getTime();
  return Number.isFinite(quoteAgeMs) && quoteAgeMs >= -5000 && quoteAgeMs <= MAX_PAPER_QUOTE_AGE_MS;
};

// Helper to start tracking a new symbol immediately
const addSymbolToTracking = (symbol) => {
  if (BASE_SYMBOLS.includes(symbol) || dynamicSymbols.includes(symbol)) return true;
  if (dynamicSymbols.length >= 500) return false;
  {
    dynamicSymbols.push(symbol);
    console.log(`📡 Started tracking: ${symbol}`);
  }
  return true;
};

module.exports.getMarketPrice = (symbol) => {
  const stock = marketData.find((s) => s.name === symbol);
  return isPaperTrading && isQuoteUsableForPaperTrading(stock) ? stock.price : null;
};

module.exports.untrackIfUnused = async (name) => {
  try {
    const symbol = toYahooSymbol(name);
    if (BASE_SYMBOLS.includes(symbol) || !dynamicSymbols.includes(symbol)) return;
    const [stillWatched, hasHolding, hasOpenOrder] = await Promise.all([
      UserModel.exists({ watchlist: symbol }),
      HoldingsModel.exists({ name }),
      OrdersModel.exists({ name, status: { $in: ["Pending", "Processing"] } }),
    ]);
    if (!stillWatched && !hasHolding && !hasOpenOrder) {
      dynamicSymbols = dynamicSymbols.filter((item) => item !== symbol);
    }
  } catch (error) {
    console.error("Failed to clean up market tracking:", error.message);
  }
};

module.exports.getLivePrices = (req, res) => {
  res.json(marketData);
};

// --- Get User's Personal Watchlist ---
module.exports.getUserWatchlist = async (req, res) => {
  try {
    const user = await UserModel.findById(req.user.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    // Map user's saved symbols to the latest market data
    const userWatchlist = user.watchlist.map(symbol => {
      const fullSymbol = symbol.includes(".") ? symbol : `${symbol}.NS`;
      const stockData = marketData.find(d => d.symbol === fullSymbol || d.name === symbol);
      return stockData || { 
        name: fullSymbol.endsWith(".BO") ? fullSymbol : fullSymbol.replace(".NS", ""),
        symbol: fullSymbol,
        price: 0, 
        percent: "0.00%", 
        isDown: false, 
        exchange: "NSE" 
      };
    });

    res.json(userWatchlist);
  } catch (error) {
    res.status(500).json({ message: "Error fetching watchlist" });
  }
};

// --- Add Stock to Watchlist ---
module.exports.addToWatchlist = async (req, res) => {
  try {
    const { symbol } = req.body;
    const userId = req.user.id;

    if (typeof symbol !== "string" || !symbol.trim()) return res.status(400).json({ message: "Symbol is required" });
    const normalizedSymbol = symbol.trim().toUpperCase().includes(".")
      ? symbol.trim().toUpperCase()
      : `${symbol.trim().toUpperCase()}.NS`;
    if (!/^[A-Z0-9^&.-]+\.(NS|BO)$/.test(normalizedSymbol)) {
      return res.status(400).json({ message: "Invalid stock symbol" });
    }

    const user = await UserModel.findById(userId);
    if (!user) return res.status(404).json({ message: "User not found" });
    if (user.watchlist.length >= 50) return res.status(400).json({ message: "Watchlist limit reached" });

    // Prevent Duplicates
    if (user.watchlist.includes(normalizedSymbol)) {
      return res.status(400).json({ message: "Stock already in watchlist" });
    }

    if (!addSymbolToTracking(normalizedSymbol)) {
      return res.status(503).json({ message: "Market tracking is full; try again later" });
    }
    user.watchlist.push(normalizedSymbol);
    await user.save();

    res.json({ message: `${normalizedSymbol} added to watchlist`, watchlist: user.watchlist });
  } catch (error) {
    console.error("Add Watchlist Error:", error);
    res.status(500).json({ message: "Failed to add stock" });
  }
};

// --- ✅ NEW: Remove Stock from Watchlist ---
module.exports.removeFromWatchlist = async (req, res) => {
  try {
    const { symbol } = req.body;
    const userId = req.user.id;
    if (typeof symbol !== "string" || !symbol.trim()) return res.status(400).json({ message: "Symbol is required" });
    const normalizedSymbol = symbol.trim().toUpperCase().includes(".")
      ? symbol.trim().toUpperCase()
      : `${symbol.trim().toUpperCase()}.NS`;

    const user = await UserModel.findById(userId);
    if (!user) return res.status(404).json({ message: "User not found" });
    
    // Filter out the symbol to remove it
    user.watchlist = user.watchlist.filter(s => s !== normalizedSymbol);
    
    await user.save();

    if (!BASE_SYMBOLS.includes(normalizedSymbol)) {
      const marketName = normalizedSymbol.endsWith(".BO") ? normalizedSymbol : normalizedSymbol.replace(".NS", "");
      const [stillWatched, hasHolding, hasPendingOrder] = await Promise.all([
        UserModel.exists({ watchlist: normalizedSymbol }),
        HoldingsModel.exists({ name: marketName }),
        OrdersModel.exists({ name: marketName, status: { $in: ["Pending", "Processing"] } }),
      ]);
      if (!stillWatched && !hasHolding && !hasPendingOrder) {
        dynamicSymbols = dynamicSymbols.filter((item) => item !== normalizedSymbol);
      }
    }
    res.json({ message: `${normalizedSymbol} removed from watchlist`, watchlist: user.watchlist });
  } catch (error) {
    console.error("Remove Watchlist Error:", error);
    res.status(500).json({ message: "Failed to remove stock" });
  }
};

// Search Engine
module.exports.searchStocks = async (req, res) => {
  const query = req.query.q;
  if (!query) return res.json([]);

  try {
    const searchResults = await yahooFinance.search(query, { quotesCount: 25, newsCount: 0 });

    let validQuotes = searchResults.quotes.filter(
      (q) => q.quoteType === "EQUITY" && (q.symbol.endsWith(".NS") || q.symbol.endsWith(".BO"))
    );

    if (validQuotes.length === 0 && !query.endsWith(".NS") && !query.endsWith(".BO")) {
      const fallbackResults = await yahooFinance.search(`${query}.NS`, { quotesCount: 10, newsCount: 0 });
      validQuotes = fallbackResults.quotes.filter(
        (q) => q.quoteType === "EQUITY" && (q.symbol.endsWith(".NS") || q.symbol.endsWith(".BO"))
      );
    }

    if (validQuotes.length === 0) return res.json([]);

    const symbolsToFetch = [...new Set(validQuotes.map((q) => q.symbol))].slice(0, 8);
    const quotePromises = symbolsToFetch.map((sym) => yahooFinance.quote(sym).catch(() => null));
    const liveDataRaw = await Promise.all(quotePromises);
    const liveData = liveDataRaw.filter((quote) => quote !== null);

    const formattedData = liveData.map((stock) => {
      const change = stock.regularMarketChangePercent || 0;
      return {
        name: stock.symbol.endsWith(".BO") ? stock.symbol : stock.symbol.replace(".NS", ""),
        symbol: stock.symbol,
        price: stock.regularMarketPrice || 0,
        percent: `${change > 0 ? "+" : ""}${change.toFixed(2)}%`,
        isDown: change < 0,
        exchange: stock.symbol.endsWith(".BO") ? "BSE" : "NSE",
        ...getQuoteMetadata(stock),
      };
    });

    res.json(formattedData);
  } catch (err) {
    console.error("Search API Error:", err.message);
    res.status(500).json({ message: "Error searching stocks" });
  }
};

module.exports.startMarketEngine = (io) => {
  let isFetchingMarketData = false;
  const fetchMarketData = async () => {
    if (isFetchingMarketData) return;
    isFetchingMarketData = true;
    try {
      const allSymbolsToFetch = [...new Set([...BASE_SYMBOLS, ...dynamicSymbols])];
      const results = await yahooFinance.quote(allSymbolsToFetch);

      marketData = results
        .filter((stock) => stock && typeof stock.symbol === "string" && Number.isFinite(stock.regularMarketPrice) && stock.regularMarketPrice > 0)
        .map((stock) => {
        const change = stock.regularMarketChangePercent || 0;
        return {
          name: stock.symbol.endsWith(".BO") ? stock.symbol : stock.symbol.replace(".NS", ""),
          symbol: stock.symbol,
          price: stock.regularMarketPrice,
          percent: `${change > 0 ? "+" : ""}${change.toFixed(2)}%`,
          isDown: change < 0,
          exchange: stock.symbol.endsWith(".BO") ? "BSE" : "NSE",
          ...getQuoteMetadata(stock),
        };
        });

      io.emit("market-data", marketData);
      if (isPaperTrading) await processPendingOrders(marketData, io);
      await recordPortfolioSnapshots(marketData);
    } catch (error) {
      console.error("Market Engine Error:", error.message);
    } finally {
      isFetchingMarketData = false;
    }
  };

  Promise.all([
    UserModel.distinct("watchlist"),
    HoldingsModel.distinct("name"),
    OrdersModel.distinct("name", { status: { $in: ["Pending", "Processing"] } }),
  ])
    .then(async ([watchlistSymbols, holdingSymbols, orderSymbols]) => {
      [...new Set([...watchlistSymbols, ...holdingSymbols, ...orderSymbols])]
        .forEach((symbol) => addSymbolToTracking(toYahooSymbol(symbol)));
      return OrdersModel.updateMany({ status: "Processing" }, { $set: { status: "Pending" } });
    })
    .then(() => {
      fetchMarketData();
      setInterval(fetchMarketData, 5000);
    })
    .catch((error) => console.error("Market engine startup failed:", error.message));
};

const processPendingOrders = async (currentMarketData, io) => {
  try {
    const pendingOrders = await OrdersModel.find({ status: "Pending" });
    const trackedNames = new Set(currentMarketData.map((stock) => stock.name));
    const untrackedSymbols = [...new Set(
      pendingOrders
        .filter((order) => !trackedNames.has(order.name))
        .map((order) => toYahooSymbol(order.name))
    )];
    const quoteBatches = [];
    for (let index = 0; index < untrackedSymbols.length; index += 100) {
      quoteBatches.push(untrackedSymbols.slice(index, index + 100));
    }
    const fallbackResults = (await Promise.all(
      quoteBatches.map((symbols) => yahooFinance.quote(symbols).catch(() => []))
    )).flat();
    const fallbackMarketData = fallbackResults
      .filter((stock) => stock && typeof stock.symbol === "string" && Number.isFinite(stock.regularMarketPrice) && stock.regularMarketPrice > 0)
      .map((stock) => ({
        name: stock.symbol.endsWith(".BO") ? stock.symbol : stock.symbol.replace(".NS", ""),
        symbol: stock.symbol,
        price: stock.regularMarketPrice,
        ...getQuoteMetadata(stock),
      }));
    const orderMarketData = [...currentMarketData, ...fallbackMarketData];

    await Promise.all(
      pendingOrders.map(async (pendingOrder) => {
        const order = await OrdersModel.findOneAndUpdate(
          { _id: pendingOrder._id, status: "Pending" },
          { $set: { status: "Processing" } },
          { returnDocument: "after" }
        );
        if (!order) return;

        let session;
        let triggerPrice;
        let updatedOrder;
        let updatedBalance;
        try {
          session = await mongoose.startSession();
          await session.withTransaction(async () => {
            const stock = orderMarketData.find((item) => item.name === order.name);
            if (!isQuoteUsableForPaperTrading(stock)) {
              order.status = "Pending";
              await order.save({ session });
              return;
            }

            if (order.orderType === "GTT" && !order.isTriggered) {
              const triggered = (order.mode === "BUY" && stock.price <= order.triggerPrice) ||
                (order.mode === "SELL" && stock.price >= order.triggerPrice);
              if (triggered) {
                order.isTriggered = true;
                triggerPrice = stock.price;
              }
              order.status = "Pending";
              await order.save({ session });
              return;
            }

            let executed = false;
            if (order.mode === "BUY" && stock.price <= order.price) {
              const executionCost = order.qty * stock.price;
              const user = order.reservedAmount > 0
                ? await UserModel.findByIdAndUpdate(
                    order.userId,
                    { $inc: { walletBalance: order.reservedAmount - executionCost } },
                    { returnDocument: "after", session }
                  )
                : await UserModel.findOneAndUpdate(
                    { _id: order.userId, walletBalance: { $gte: executionCost } },
                    { $inc: { walletBalance: -executionCost } },
                    { returnDocument: "after", session }
                  );
              if (!user) {
                order.status = "Rejected";
                await order.save({ session });
                updatedOrder = order.toObject();
                return;
              }
              updatedBalance = user.walletBalance;

              const holding = await HoldingsModel.findOne({ name: order.name, userId: order.userId }).session(session);
              if (holding) {
                const totalQty = holding.qty + order.qty;
                holding.avg = ((holding.qty * holding.avg) + executionCost) / totalQty;
                holding.qty = totalQty;
                await holding.save({ session });
              } else {
                await HoldingsModel.create([{
                  userId: order.userId, name: order.name, qty: order.qty,
                  avg: stock.price, price: stock.price, net: "0.00%", day: "0.00%", isLoss: false,
                }], { session });
              }
              executed = true;
            } else if (order.mode === "SELL" && stock.price >= order.price) {
              if (order.sharesReserved) {
                const holding = await HoldingsModel.findOneAndUpdate(
                  { name: order.name, userId: order.userId, qty: { $gte: order.qty }, reservedQty: { $gte: order.qty } },
                  { $inc: { qty: -order.qty, reservedQty: -order.qty } },
                  { returnDocument: "after", session }
                );
                if (!holding) {
                  order.status = "Rejected";
                  await order.save({ session });
                  updatedOrder = order.toObject();
                  return;
                }
                if (holding.qty === 0) await HoldingsModel.deleteOne({ _id: holding._id }, { session });
              }
              const user = await UserModel.findByIdAndUpdate(
                order.userId,
                { $inc: { walletBalance: order.qty * stock.price } },
                { returnDocument: "after", session }
              );
              if (!user) {
                order.status = "Rejected";
                await order.save({ session });
                updatedOrder = order.toObject();
                return;
              }
              updatedBalance = user.walletBalance;
              executed = true;
            }

            order.status = executed ? "Executed" : "Pending";
            await order.save({ session });
            if (executed) updatedOrder = { ...order.toObject(), newBalance: updatedBalance };
          });

          if (triggerPrice !== undefined) {
            const user = await UserModel.findById(order.userId);
            const message = `Your ${order.mode} order for ${order.qty} shares of ${order.name} was triggered at ₹${triggerPrice}.`;
            io?.to(`user:${order.userId.toString()}`).emit("personal-alert", { title: "GTT Triggered 🎯", message });
            if (user?.telegramChatId) sendTelegramAlert(user.telegramChatId, `🎯 <b>Swayam Capital GTT Alert</b>\n\n${message}`);
          }
          if (updatedOrder) io?.to(`user:${order.userId.toString()}`).emit("order-updated", updatedOrder);
      if (updatedOrder && (updatedOrder.status === "Rejected" || (updatedOrder.status === "Executed" && order.mode === "SELL"))) {
        await module.exports.untrackIfUnused(order.name);
      }
        } catch (error) {
          console.error("Pending order processing failed:", error);
          await OrdersModel.updateOne({ _id: order._id, status: "Processing" }, { $set: { status: "Pending" } });
        } finally {
          if (session) await session.endSession();
        }
      })
    );
  } catch (err) {
    console.error("Order matching error:", err);
  }
};

module.exports.getHistoricalData = async (req, res) => {
  try {
    let symbol = req.params.symbol; 
    let fetchSymbol = symbol;
    if (!symbol.startsWith("^") && !symbol.includes(".")) {
      fetchSymbol = `${symbol}.NS`;
    }

    const pastDate = new Date();
    pastDate.setFullYear(pastDate.getFullYear() - 5); 
    const period1 = pastDate.toISOString().split("T")[0];

    const queryOptions = { period1: period1, interval: "1d" };
    const result = await yahooFinance.chart(fetchSymbol, queryOptions);

    if (!result || !result.quotes || result.quotes.length === 0) {
      return res.status(404).json({ message: `Data not found for ${fetchSymbol}` });
    }

    const formattedData = result.quotes
      .filter((candle) => candle.date && candle.open !== null && candle.close !== null)
      .map((candle) => ({
        time: candle.date.toISOString().split("T")[0],
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
      }));

    res.json(formattedData);
  } catch (error) {
    console.error("Error fetching history for:", req.params.symbol, error.message);
    res.status(500).json({ message: "Failed to fetch graph data" });
  }
};
