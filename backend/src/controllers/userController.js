const UserModel = require("../models/UserModel");
const TransactionModel = require("../models/TransactionModel");
const HoldingsModel = require("../models/HoldingsModel"); // <--- YOU MISSED THIS IMPORT
const OrdersModel = require("../models/OrdersModel");

module.exports.getTransactions = async (req, res) => {
  try {
    const transactions = await TransactionModel.find({
      userId: req.user.id,
    }).sort({ createdAt: -1 });
    res.json(transactions);
  } catch (error) {
    console.error("Get Transactions Error:", error);
    res
      .status(500)
      .json({ message: "Error fetching transactions", error: error.message });
  }
};

module.exports.getUserProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    
    // Fetch User
    const user = await UserModel.findById(userId).select("-password");
    if (!user) return res.status(404).json({ message: "User not found" });

    // Fetch Holdings to calculate Used Margin
    // This line works now because we imported HoldingsModel at the top
    const [holdings, pendingBuyOrders] = await Promise.all([
      HoldingsModel.find({ userId }),
      OrdersModel.find({ userId, mode: "BUY", status: { $in: ["Pending", "Processing"] } }).select("reservedAmount"),
    ]);
    
    // Calculate total invested amount (Used Margin)
    const usedMargin = holdings.reduce((total, stock) => {
        return total + (stock.qty * stock.avg);
    }, 0);
    const reservedFunds = pendingBuyOrders.reduce((total, order) => total + (order.reservedAmount || 0), 0);

    // Send both user data and the calculated margin
    res.json({ 
        ...user.toObject(), 
        usedMargin,
        reservedFunds,
    });

  } catch (error) {
    console.error("Profile Error:", error);
    res.status(500).json({ message: "Error fetching profile", error });
  }
};

module.exports.updateAvatar = async (req, res) => {
  try {
    const { avatar } = req.body;
    const userId = req.user.id;
    if (!avatar) return res.status(400).json({ message: "No image provided" });
    const user = await UserModel.findByIdAndUpdate(
      userId,
      { avatar: avatar },
      { returnDocument: "after" } 
    ).select("-password");
    res.json({ message: "Profile picture updated successfully!", user });
  } catch (error) {
    res.status(500).json({ message: "Error updating avatar", error });
  }
};

module.exports.updateProfile = async (req, res) => {
  try {
    const { name, phone } = req.body;
    const userId = req.user.id;
    const normalizedName = typeof name === "string" ? name.trim() : "";
    const normalizedPhone = typeof phone === "string" ? phone.trim() : "";
    if (!normalizedName || !/^\d{10}$/.test(normalizedPhone)) {
      return res.status(400).json({ message: "Enter a name and a valid 10-digit phone number" });
    }
    const existingUser = await UserModel.exists({ phone: normalizedPhone, _id: { $ne: userId } });
    if (existingUser) return res.status(409).json({ message: "Phone number is already in use" });

    const updatedUser = await UserModel.findByIdAndUpdate(
      userId,
      { name: normalizedName, phone: normalizedPhone },
      { returnDocument: "after", runValidators: true }
    ).select("-password");
    if (!updatedUser) return res.status(404).json({ message: "User not found" });

    res.json({ message: "Profile updated successfully!", user: updatedUser });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "Phone number is already in use" });
    console.error("Update Profile Error:", error);
    res.status(500).json({ message: "Error updating profile", error: error.message });
  }
};



module.exports.updateTelegramId = async (req, res) => {
  try {
    const { telegramChatId } = req.body;
    
    // req.user.id comes from your JWT authMiddleware
    const userId = req.user.id; 

    await UserModel.findByIdAndUpdate(userId, { telegramChatId });

    res.json({ message: "Telegram ID saved! Push alerts are now active." });
  } catch (error) {
    console.error("Telegram update error:", error);
    res.status(500).json({ message: "Failed to save Telegram ID" });
  }
};
