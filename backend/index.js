const express = require("express");
const dotenv = require("dotenv");
const cors = require("cors");
const bodyParser = require("body-parser");
const connectDB = require("./src/config/db");
const http = require("http");
const { Server } = require("socket.io");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const jwt = require("jsonwebtoken");

dotenv.config();
const tradingMode = require("./src/config/tradingMode");

// Ensure critical variables exist
if (!process.env.JWT_SECRET || !process.env.MONGODB_URL) {
  console.error("FATAL ERROR: JWT_SECRET or MONGODB_URL is not defined.");
  process.exit(1); 
}

connectDB();

const app = express();
const PORT = process.env.PORT || 3002;

// Trust Proxy (Required for Render)
app.set('trust proxy', 1);

app.use(helmet());

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, 
  max: 100, 
  message: "Too many requests from this IP",
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/auth", limiter);

app.use("/market/search", rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: "Search limit reached. Try again shortly.",
}));
app.use("/market/history", rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: "Chart request limit reached. Try again shortly.",
}));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: ["http://localhost:5173","https://swayamcapital.vercel.app"],
    methods: ["GET", "POST"],
    credentials: true
  }
});
app.set("io", io);

io.on("connection", (socket) => {
  const token = socket.handshake.auth?.token;
  if (!token) return;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    socket.join(`user:${decoded.id}`);
  } catch {
    socket.disconnect(true);
  }
});

app.use(cors({
  origin: ["http://localhost:5173","https://swayamcapital.vercel.app"],
  credentials: true
}));

app.use(bodyParser.json({ limit: "1mb" }));
app.use(bodyParser.urlencoded({ limit: "1mb", extended: true }));

// Root Route
app.get("/", (req, res) => {
    res.send("<h1>Swayam Capital Backend is Running!</h1>");
});

app.get("/config", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({
    tradingMode: tradingMode.liveBrokerConfigured ? tradingMode.tradingMode : "paper",
    requestedTradingMode: tradingMode.tradingMode,
    brokerConnected: tradingMode.liveBrokerConfigured,
    liveTradingAvailable: tradingMode.liveBrokerConfigured,
    orderExecutionAvailable: false,
    razorpayMode: tradingMode.razorpayMode,
    razorpayKeyId: tradingMode.razorpayKeyId,
    paymentsEnabled: tradingMode.paymentsEnabled,
    withdrawalsEnabled: tradingMode.withdrawalsEnabled,
  });
});

// Routes
app.use("/", require("./src/routes/holdingsRoute")); 
app.use("/", require("./src/routes/ordersRoute"));
app.use("/auth", require("./src/routes/authRoute")); 
app.use("/market", require("./src/routes/marketRoute")); 
app.use("/user", require("./src/routes/userRoute")); 
app.use("/payment", require("./src/routes/paymentRoute"));
app.use("/portfolio", require("./src/routes/portfolioRoute"));

require("./src/controllers/marketController").startMarketEngine(io);

// Global Error Handler
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ message: "Internal Server Error", error: err.message });
});

server.listen(PORT, () => {
    console.log(`Server started on port ${PORT}`);
});
