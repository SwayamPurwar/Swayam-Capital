const router = require("express").Router();
const authMiddleware = require("../middleware/authMiddleware");
const { getPortfolioHistory } = require("../controllers/portfolioController");

router.get("/history", authMiddleware, getPortfolioHistory);

module.exports = router;
