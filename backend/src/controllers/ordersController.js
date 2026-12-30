const OrdersModel = require("../models/OrdersModel");
const mongoose = require("mongoose");
const HoldingsModel = require("../models/HoldingsModel");
const UserModel = require("../models/UserModel");
const { getMarketPrice, untrackIfUnused } = require("./marketController");
const { z } = require("zod"); 
const { isPaperTrading } = require("../config/tradingMode");

// Validation Schema
const orderSchema = z.object({
  name: z.string().min(1),
  qty: z.number().int().positive("Quantity must be a positive integer"),
  price: z.number().positive("Price must be positive"),
  mode: z.enum(["BUY", "SELL"]),
  triggerPrice: z.number().optional(), // New optional field
  orderType: z.enum(["LIMIT", "GTT"]).optional(), // New optional field
});

module.exports.createNewOrder = async (req, res) => {
  if (!isPaperTrading) {
    return res.status(503).json({ message: "Live trading is unavailable because no broker is connected. No order was sent." });
  }
  let session;
  try {
    // 1. INPUT VALIDATION
    const validation = orderSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({ message: validation.error.issues[0].message });
    }

    const { name, qty, price, mode, triggerPrice, orderType } = validation.data;
    const userId = req.user.id;
    const orderTypeValue = orderType || "LIMIT";

    // Get live price
    const livePrice = getMarketPrice(name);
    if (!livePrice) return res.status(503).json({ message: "A regular-session quote no more than 15 minutes old is unavailable. No paper order was placed." });

    // Determine Status (Limit Order Logic)
    let isPending = false;
    if (mode === "BUY" && price < livePrice) isPending = true;
    if (mode === "SELL" && price > livePrice) isPending = true;

    const shouldPend = isPending || orderTypeValue === "GTT";
    if (orderTypeValue === "GTT" && (!Number.isFinite(triggerPrice) || triggerPrice <= 0)) {
      return res.status(400).json({ message: "GTT orders require a positive trigger price" });
    }

    session = await mongoose.startSession();
    let result;
    await session.withTransaction(async () => {
      let user = await UserModel.findById(userId).session(session);
      if (!user) {
        result = { status: 404, message: "User not found" };
        return;
      }

      if (mode === "BUY") {
        const reserveOrExecutionCost = qty * (shouldPend ? price : livePrice);
        if (shouldPend) {
          // Reserve the maximum order cost so multiple pending orders cannot
          // each claim the same available wallet balance.
          user = await UserModel.findOneAndUpdate(
            { _id: userId, walletBalance: { $gte: reserveOrExecutionCost } },
            { $inc: { walletBalance: -reserveOrExecutionCost } },
            { returnDocument: "after", session }
          );
          if (!user) {
            result = { status: 400, message: "Insufficient funds" };
            return;
          }
        } else {
          // Marketable limit orders execute immediately at the live price.
          user = await UserModel.findOneAndUpdate(
            { _id: userId, walletBalance: { $gte: reserveOrExecutionCost } },
            { $inc: { walletBalance: -reserveOrExecutionCost } },
            { returnDocument: "after", session }
          );
          if (!user) {
            result = { status: 400, message: "Insufficient funds" };
            return;
          }

          const holding = await HoldingsModel.findOne({ name, userId }).session(session);
          if (holding) {
            const totalQty = holding.qty + qty;
            holding.avg = ((holding.qty * holding.avg) + reserveOrExecutionCost) / totalQty;
            holding.qty = totalQty;
            await holding.save({ session });
          } else {
            await HoldingsModel.create([{
              userId, name, qty, avg: livePrice, price: livePrice,
              net: "0.00%", day: "0.00%", isLoss: false,
            }], { session });
          }
        }

        const [newOrder] = await OrdersModel.create([{
          userId, name, qty, price, mode,
          status: shouldPend ? "Pending" : "Executed",
          orderType: orderTypeValue,
          triggerPrice: triggerPrice || 0,
          ...(shouldPend ? { reservedAmount: reserveOrExecutionCost } : {}),
        }], { session });
        result = { newOrder, newBalance: user.walletBalance };
        return;
      }

      const holdingUpdate = shouldPend
        ? { $inc: { reservedQty: qty } }
        : { $inc: { qty: -qty } };
      const holding = await HoldingsModel.findOneAndUpdate(
        {
          name,
          userId,
          $expr: { $gte: [{ $subtract: ["$qty", { $ifNull: ["$reservedQty", 0] }] }, qty] },
        },
        holdingUpdate,
        { returnDocument: "after", session }
      );
      if (!holding) {
        result = { status: 400, message: "Insufficient shares to sell" };
        return;
      }
      if (!shouldPend && holding.qty === 0) await HoldingsModel.deleteOne({ _id: holding._id }, { session });

      if (!shouldPend) {
        user = await UserModel.findByIdAndUpdate(
          userId,
          { $inc: { walletBalance: qty * livePrice } },
          { returnDocument: "after", session }
        );
      }

      const [newOrder] = await OrdersModel.create([{
        userId, name, qty, price, mode,
        status: shouldPend ? "Pending" : "Executed",
        orderType: orderTypeValue,
        triggerPrice: triggerPrice || 0,
        reservedAvg: holding.avg,
        sharesReserved: shouldPend,
      }], { session });
      result = { newOrder, newBalance: user.walletBalance };
    });

    if (result?.status) return res.status(result.status).json({ message: result.message });
    if (result?.newOrder) {
      req.app.get("io")?.to(`user:${userId}`).emit("order-updated", result.newOrder);
      if (mode === "SELL" && !shouldPend) await untrackIfUnused(name);
    }
    return res.json({ message: `${mode === "BUY" ? "Buy" : "Sell"} order placed!`, ...result });

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Error processing order" });
  } finally {
    if (session) await session.endSession();
  }
};

// NEW: Cancel a pending order
module.exports.cancelOrder = async (req, res) => {
  let session;
  try {
    session = await mongoose.startSession();
    const orderId = req.params.id;
    let order;
    let result;

    await session.withTransaction(async () => {
      order = await OrdersModel.findOneAndUpdate(
        { _id: orderId, userId: req.user.id, status: "Pending" },
        { $set: { status: "Cancelled" } },
        { returnDocument: "after", session }
      );
      if (!order) return;

      if (order.mode === "BUY" && order.reservedAmount > 0) {
        const user = await UserModel.findByIdAndUpdate(
          req.user.id,
          { $inc: { walletBalance: order.reservedAmount } },
          { returnDocument: "after", session }
        );
        result = { newBalance: user?.walletBalance };
        return;
      }
      if (order.mode !== "SELL") return;

      if (order.sharesReserved) {
        const holding = await HoldingsModel.findOneAndUpdate(
          { name: order.name, userId: req.user.id, reservedQty: { $gte: order.qty } },
          { $inc: { reservedQty: -order.qty } },
          { returnDocument: "after", session }
        );
        if (!holding) throw new Error("Reserved shares could not be restored");
        return;
      }

      const holding = await HoldingsModel.findOne({ name: order.name, userId: req.user.id }).session(session);
      if (holding) {
        const currentCost = holding.qty * holding.avg;
        const restoredCost = order.qty * (order.reservedAvg || order.price);
        const restoredQty = holding.qty + order.qty;
        holding.avg = (currentCost + restoredCost) / restoredQty;
        holding.qty = restoredQty;
        await holding.save({ session });
      } else {
        await HoldingsModel.create([{
          userId: req.user.id, name: order.name, qty: order.qty,
          avg: order.reservedAvg || order.price, price: order.price,
          net: "0.00%", day: "0.00%", isLoss: false,
        }], { session });
      }
    });

    if (!order) return res.status(404).json({ message: "Order not found" });

    req.app.get("io")?.to(`user:${req.user.id}`).emit("order-updated", {
      ...order.toObject(),
      ...result,
    });
    await untrackIfUnused(order.name);
    res.json({ message: "Order cancelled successfully", ...result });
  } catch (error) {
    console.error("Cancel Order Error:", error);
    res.status(500).json({ message: "Failed to cancel order" });
  } finally {
    if (session) await session.endSession();
  }
};
