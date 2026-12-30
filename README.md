# Swayam-Capital — Full-Stack Trading Platform

<p align="center">
  <img src="https://img.shields.io/badge/React-19-blue?style=for-the-badge&logo=react" alt="React 19" />
  <img src="https://img.shields.io/badge/Vite-purple?style=for-the-badge&logo=vite" alt="Vite" />
  <img src="https://img.shields.io/badge/Node.js-green?style=for-the-badge&logo=node.js" alt="Node.js" />
  <img src="https://img.shields.io/badge/Express-black?style=for-the-badge&logo=express" alt="Express" />
  <img src="https://img.shields.io/badge/MongoDB-darkgreen?style=for-the-badge&logo=mongodb" alt="MongoDB" />
  <img src="https://img.shields.io/badge/Socket.io-black?style=for-the-badge&logo=socket.io" alt="Socket.io" />
  <img src="https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge" alt="License MIT" />
</p>

<p align="center">
  <strong>A paper-trading dashboard inspired by broker platforms.</strong><br/>
  Track markets, execute paper trades, manage your portfolio,<br/>
  and analyze historical candlestick charts.
</p>

<p align="center">
  <a href="https://github.com/SwayamPurwar/Swayam-Capital">
    <img src="https://img.shields.io/badge/GitHub-Source_Code-black?style=for-the-button&logo=github" alt="GitHub" />
  </a>
</p>

---

## ✨ Features

| Feature | Description |
|---|---|
| 📈 Market Quotes | Yahoo Finance informational quotes streamed through WebSockets; quote age and provider delay are shown where available |
| 🕯️ Interactive Charting | Advanced candlestick charts powered by Lightweight Charts and Chart.js |
| 💼 Portfolio Management | Track holdings, active positions, and order history in real-time |
| 💳 Funds | Paper wallet and simulated ledger; real deposits and withdrawals are disabled |
| 📱 Instant Notifications | Important account and trade alerts via Twilio (SMS) and Nodemailer |
| 🔐 Secure Authentication | Robust user authentication using JWT, bcrypt, and helmet for security |
| 🛡️ Input Validation | Strict schema validation across all endpoints using Zod |
| 🎨 Modern UI | Responsive, high-performance interface built with Material UI (MUI) |

## 🛠️ Tech Stack

| Category | Technology |
|---|---|
| **Frontend Framework** | React 19 + Vite |
| **Backend Framework** | Node.js + Express.js 5 |
| **Database** | MongoDB (Mongoose) |
| **Real-Time Engine** | Socket.io |
| **Market Data** | yahoo-finance2 (informational only; not an execution-grade or licensed real-time feed) |
| **Charting** | Lightweight Charts / React-Chartjs-2 |
| **Styling** | Material UI / Custom CSS |
| **Payments** | Razorpay test checkout credits virtual paper funds; live deposits and withdrawals are disabled |
| **Communications** | Twilio / Nodemailer |

## 📁 Project Structure

```text
swayam-capital/
├── backend/
│   ├── src/
│   │   ├── config/          # Database and server configurations
│   │   ├── controllers/     # Route logic (auth, holdings, market, orders, payment)
│   │   ├── middleware/      # JWT verification and rate limiting
│   │   ├── models/          # Mongoose schemas (User, Holdings, Orders, Transactions)
│   │   └── routes/          # Express API route definitions
│   ├── index.js             # Express application entry point
│   ├── dummyData.js         # Database seeding scripts
│   └── package.json         # Backend dependencies
├── frontend/
│   ├── public/              # Static assets
│   ├── src/
│   │   ├── components/      # Reusable UI (CandleStickChart, TopBar, WatchList)
│   │   ├── context/         # React Context for global state (UserContext)
│   │   ├── hooks/           # Custom React hooks (useMarketData)
│   │   ├── pages/           # Main views (Dashboard, Holdings, Orders, Funds)
│   │   ├── services/        # API integration (Axios client)
│   │   ├── App.jsx          # Root component layout
│   │   └── main.jsx         # React DOM rendering
│   ├── vite.config.js       # Vite build configuration
│   └── package.json         # Frontend dependencies
```

## 🚀 Getting Started

### Prerequisites
- Node.js 18+ and npm
- MongoDB replica set (Atlas or a local replica-set-enabled instance; transactions are used for wallet and order updates)

### Installation

1. **Clone the repository:**
   ```bash
   git clone [https://github.com/SwayamPurwar/Swayam-Capital.git](https://github.com/SwayamPurwar/Swayam-Capital.git)
   cd Swayam-Capital
   ```
2. **Install dependencies:**
   ```bash
   cd backend
   npm install
   ```
3. **Install Frontend Dependencies:**
   ```bash
   cd ../frontend
   npm install
   ```
4. **Setup Environment Variables:**
Create `.env` files in both the backend and frontend directories based on the tables below
 
5. **Run the Development Servers:** 

   **Terminal 1 (Backend):**
   ```bash
   cd backend
   npm run dev
   ```

   **Terminal 2 (Frontend):**
   ```bash
   cd frontend
   npm run dev
   ```

## 🔑 Environment Variables

The app runs in **paper trading mode** by default. Orders update the simulated portfolio and are never sent to a broker. Razorpay Checkout remains available in test mode and successful test payments credit virtual paper funds only. Live deposits and withdrawals remain disabled because the app does not connect broker cash or payouts. Setting `TRADING_MODE=live` does not enable live orders: the API rejects order placement until a broker adapter is implemented and configured. `GET /config` reports current capabilities. Payment verification remains available for previously initiated payments.

Yahoo Finance quotes are used for free display and may be delayed; the provider does not guarantee a fixed delay or realtime service level. Paper orders can use a quote only during the regular session when its timestamp is no more than 15 minutes old and any reported delay is no more than 15 minutes. Simulated fills are approximate and are never sent to a broker. Razorpay test deposits continue to credit virtual paper funds only; withdrawals are disabled.

### Backend (backend/.env)

| Variable | Description | Required |
|---|---|---|
| PORT | API Port (e.g., 3000) | ✅ |
| MONGODB_URL | MongoDB connection string | ✅ |
| JWT_SECRET | Secret key for signing tokens | ✅ |
| TRADING_MODE | `paper` (default); `live` is unavailable until a broker adapter is connected | — |
| RAZORPAY_MODE | `test` (default); live-mode checkout is disabled without a connected broker | — |
| RAZORPAY_KEY_ID | Razorpay key ID. Test deposits require an `rzp_test_` key | For test deposits |
| RAZORPAY_KEY_SECRET | Razorpay secret for order creation and signature verification | For test deposits |
| EMAIL_USER | SMTP email address | ✅ |
| EMAIL_PASS |SMTP email password | ✅ |

### Frontend (frontend/.env)

| Variable | Description |Required |
|---|---|---|
| VITE_API_URL | Backend API Base URL | ✅ |
| VITE_WS_URL | WebSocket Server URL | ✅ |


## 🔌 Core API Routes

| Route | Method | Description |
|---|---|---|
| /api/auth/signup | POST | Register a new user |
| /api/auth/login | POST | Authenticate and receive JWT |
| /market/prices | GET | Fetch informational quote data |
| /newOrder | POST | Disabled until an execution-grade market-data provider is connected |
| /allHoldings | GET | Retrieve the authenticated user's paper holdings |
| /payment/create-order | POST | Create a Razorpay test-mode checkout order |
| /payment/verify-payment | POST | Verify an already initiated Razorpay payment |
| /config | GET | Report trading and payment capabilities |


## 🤝 Contributing

We welcome contributions! To contribute:

1. **Fork** the repository.
2. **Create** a new branch: `git checkout -b feature/your-feature-name`.
3. **Commit** your changes: `git commit -m 'Add some feature'`.
4. **Push** to the branch: `git push origin feature/your-feature-name`.
5. **Open** a Pull Request.

Please ensure your code follows the existing style and includes proper TypeScript types.

## 👨‍💻 Author

**Swayam Purwar**
- **LinkedIn**: [Swayam Purwar](https://www.linkedin.com/in/SwayamPurwar)
- **GitHub**: [@SwayamPurwar](https://github.com/SwayamPurwar/)
- **Email**: [swayampurwar111104@gmail.com](mailto:swayampurwar111104@gmail.com)

## 📄 License

This project is licensed under the **MIT License** - see the [LICENSE](LICENSE) file for details.

---

<p align="center">
  Built with ❤️ by Swayam Purwar
  <br/>
  <a href="https://swayamcapital.vercel.app/">Live Demo</a>
</p>
