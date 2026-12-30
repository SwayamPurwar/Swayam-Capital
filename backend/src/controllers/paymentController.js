const Razorpay = require("razorpay");
const crypto = require("crypto");
const mongoose = require("mongoose");
const UserModel = require("../models/UserModel");
const TransactionModel = require("../models/TransactionModel");
const PaymentOrderModel = require("../models/PaymentOrderModel");
const { paymentsEnabled, withdrawalsEnabled, razorpayKeySecret } = require("../config/tradingMode");

const toPaise = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  const paise = Math.round(amount * 100);
  if (!Number.isSafeInteger(paise) || Math.abs(amount * 100 - paise) > 1e-7) return null;
  return paise;
};

const getRazorpayClient = () => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
};

// 1. Create Order (Deposit)
module.exports.createOrder = async (req, res) => {
  if (!paymentsEnabled) {
    return res.status(503).json({ message: "Razorpay deposits require configured test-mode credentials while trading remains paper-only." });
  }
  try {
    const razorpay = getRazorpayClient();
    if (!razorpay) return res.status(503).json({ message: "Razorpay test credentials are not configured." });
    const amountInPaise = toPaise(req.body.amount);
    if (amountInPaise === null || amountInPaise < 100) {
      return res.status(400).json({ message: "Invalid amount" });
    }
    const amount = amountInPaise / 100;

    const options = {
      amount: amountInPaise, // Amount in paise (e.g., 500 INR = 50000 paise)
      currency: "INR",
      receipt: `receipt_${Date.now()}`,
    };

    const order = await razorpay.orders.create(options);
    await PaymentOrderModel.create({
      userId: req.user.id,
      razorpayOrderId: order.id,
      amount,
    });
    res.json(order);
  } catch (error) {
    console.error("Razorpay Error:", error);
    res.status(500).json({ message: "Failed to create order" });
  }
};

// 2. Verify Payment (Deposit)
module.exports.verifyPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const userId = req.user.id;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ message: "Missing payment details" });
    }
    if (!razorpayKeySecret) {
      return res.status(503).json({ message: "Razorpay credentials are not configured." });
    }
    const razorpay = getRazorpayClient();
    if (!razorpay) return res.status(503).json({ message: "Razorpay credentials are not configured." });

    // Verify Signature
    const body = razorpay_order_id + "|" + razorpay_payment_id;
    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(body.toString())
      .digest("hex");

    const expected = Buffer.from(expectedSignature, "hex");
    const received = Buffer.from(razorpay_signature, "hex");
    if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
      res.status(400).json({ message: "Invalid signature" });
      return;
    }

    const paymentOrder = await PaymentOrderModel.findOne({ razorpayOrderId: razorpay_order_id, userId });
    if (!paymentOrder) {
      return res.status(409).json({ message: "Payment was already processed or is invalid" });
    }

    const [razorpayOrder, payment] = await Promise.all([
      razorpay.orders.fetch(razorpay_order_id),
      razorpay.payments.fetch(razorpay_payment_id),
    ]);
    if (
      razorpayOrder.id !== paymentOrder.razorpayOrderId ||
      razorpayOrder.amount !== Math.round(paymentOrder.amount * 100) ||
      payment.order_id !== razorpayOrder.id ||
      payment.amount !== razorpayOrder.amount ||
      payment.currency !== "INR" ||
      payment.status !== "captured"
    ) {
      return res.status(400).json({ message: "Payment is not captured for this order" });
    }

    if (paymentOrder.status === "COMPLETED") {
      const alreadyCredited = await TransactionModel.exists({
        userId,
        transactionId: razorpay_payment_id,
        type: "DEPOSIT",
      });
      if (alreadyCredited) {
        const user = await UserModel.findById(userId).select("walletBalance");
        return res.json({ message: "Payment already credited", newBalance: user?.walletBalance });
      }
    }
    if (paymentOrder.status !== "PENDING") {
      return res.status(409).json({ message: "Payment verification is already in progress" });
    }

    const session = await mongoose.startSession();
    let outcome;
    try {
      await session.withTransaction(async () => {
        const claimedOrder = await PaymentOrderModel.findOneAndUpdate(
          { _id: paymentOrder._id, status: "PENDING" },
          { $set: { status: "PROCESSING" } },
          { returnDocument: "after", session }
        );
        if (!claimedOrder) {
          outcome = { status: 409, message: "Payment was already processed" };
          return;
        }

        const alreadyRecorded = await TransactionModel.findOne({ transactionId: razorpay_payment_id }).session(session);
        if (alreadyRecorded) {
          await PaymentOrderModel.updateOne(
            { _id: claimedOrder._id, status: "PROCESSING" },
            { $set: { status: "COMPLETED" } },
            { session }
          );
          outcome = { status: 409, message: "Payment was already credited" };
          return;
        }

        const user = await UserModel.findByIdAndUpdate(
          userId,
          { $inc: { walletBalance: claimedOrder.amount } },
          { returnDocument: "after", session }
        );
        if (!user) {
          await PaymentOrderModel.updateOne(
            { _id: claimedOrder._id, status: "PROCESSING" },
            { $set: { status: "PENDING" } },
            { session }
          );
          outcome = { status: 404, message: "User not found" };
          return;
        }

        await TransactionModel.create([{
          userId,
          type: "DEPOSIT",
          amount: claimedOrder.amount,
          transactionId: razorpay_payment_id,
          status: "COMPLETED",
        }], { session });
        await PaymentOrderModel.updateOne(
          { _id: claimedOrder._id, status: "PROCESSING" },
          { $set: { status: "COMPLETED" } },
          { session }
        );
        outcome = { balance: user.walletBalance };
      });
    } finally {
      await session.endSession();
    }

    if (outcome?.status === 409) {
      const [completedOrder, transaction, user] = await Promise.all([
        PaymentOrderModel.findById(paymentOrder._id),
        TransactionModel.findOne({ userId, transactionId: razorpay_payment_id, type: "DEPOSIT" }),
        UserModel.findById(userId).select("walletBalance"),
      ]);
      if (completedOrder?.status === "COMPLETED" && transaction) {
        return res.json({ message: "Payment already credited", newBalance: user?.walletBalance });
      }
    }
    if (outcome?.status) return res.status(outcome.status).json({ message: outcome.message });
    res.json({ message: "Payment successful", newBalance: outcome.balance });
  } catch (error) {
    console.error("Verify Error:", error);
    res.status(500).json({ message: "Payment verification failed" });
  }
};

// 3. Withdraw Funds
module.exports.withdrawFunds = async (req, res) => {
  if (!withdrawalsEnabled) {
    return res.status(503).json({ message: "Withdrawals are unavailable because this wallet is a paper-trading balance." });
  }
  let session;
  try {
    const amountInPaise = toPaise(req.body.amount);
    const userId = req.user.id;

    if (amountInPaise === null || amountInPaise <= 0) {
      return res.status(400).json({ message: "Invalid amount" });
    }
    const amount = amountInPaise / 100;

    session = await mongoose.startSession();
    let outcome;
    await session.withTransaction(async () => {
      const user = await UserModel.findOneAndUpdate(
        { _id: userId, walletBalance: { $gte: amount } },
        { $inc: { walletBalance: -amount } },
        { returnDocument: "after", session }
      );
      if (!user) {
        const exists = await UserModel.exists({ _id: userId }).session(session);
        outcome = exists
          ? { status: 400, message: "Insufficient funds" }
          : { status: 404, message: "User not found" };
        return;
      }

      await TransactionModel.create([{
        userId,
        type: "WITHDRAW",
        amount,
        transactionId: `WD_${crypto.randomUUID()}`,
        status: "COMPLETED",
      }], { session });
      outcome = { balance: user.walletBalance };
    });

    if (outcome?.status) return res.status(outcome.status).json({ message: outcome.message });
    res.json({ message: "Withdrawal successful", newBalance: outcome.balance });
  } catch (error) {
    res.status(500).json({ message: "Withdrawal failed" });
  } finally {
    if (session) await session.endSession();
  }
};

// 4. Get Transaction History
module.exports.getTransactions = async (req, res) => {
  try {
    const transactions = await TransactionModel.find({ userId: req.user.id }).sort({ date: -1 });
    res.json(transactions);
  } catch (error) {
    res.status(500).json({ message: "Error fetching transactions" });
  }
};
