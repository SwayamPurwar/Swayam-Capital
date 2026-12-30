const tradingMode = (process.env.TRADING_MODE || "paper").trim().toLowerCase();
const razorpayMode = (process.env.RAZORPAY_MODE || "test").trim().toLowerCase();
const razorpayKeyId = process.env.RAZORPAY_KEY_ID || "";
const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET || "";

if (!["paper", "live"].includes(tradingMode)) {
  throw new Error("TRADING_MODE must be either 'paper' or 'live'.");
}
if (!["test", "live"].includes(razorpayMode)) {
  throw new Error("RAZORPAY_MODE must be either 'test' or 'live'.");
}

const paymentsEnabled = razorpayMode === "test" &&
  /^rzp_test_/.test(razorpayKeyId) &&
  razorpayKeySecret.length > 0;

module.exports = {
  tradingMode,
  isPaperTrading: tradingMode === "paper",
  isLiveTrading: tradingMode === "live",
  liveBrokerConfigured: false,
  razorpayMode,
  razorpayKeyId: paymentsEnabled ? razorpayKeyId : null,
  razorpayKeySecret,
  paymentsEnabled,
  withdrawalsEnabled: false,
};
