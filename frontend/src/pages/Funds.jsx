import React, { useState, useEffect, useContext } from "react";
import axios from "axios";
import { toast } from "react-toastify";
import { API_URL } from "../config";
import { UserContext } from "../context/UserContextValue";
import FundsWindow from "../components/FundsWindow";

const RowItem = ({ label, value, isBlue }) => (
  <div style={{ display: "flex", justifyContent: "space-between", padding: "15px 0", borderBottom: "1px solid #2b2b2b", fontSize: "13px" }}>
    <span style={{ color: "#888" }}>{label}</span>
    <span style={{ color: isBlue ? "#4184f3" : "#cecece", fontWeight: isBlue ? "500" : "400" }}>{value}</span>
  </div>
);

let razorpayLoadPromise;
const loadRazorpay = () => {
  if (window.Razorpay) return Promise.resolve();
  if (!razorpayLoadPromise) {
    razorpayLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.onload = () => window.Razorpay ? resolve() : reject(new Error("Razorpay SDK did not initialize"));
      script.onerror = () => reject(new Error("Could not load Razorpay Checkout"));
      document.body.appendChild(script);
    }).catch((error) => {
      razorpayLoadPromise = undefined;
      throw error;
    });
  }
  return razorpayLoadPromise;
};

const Funds = () => {
  const { user, updateBalance } = useContext(UserContext);
  const [transactions, setTransactions] = useState([]);
  const [platformConfig, setPlatformConfig] = useState({ tradingMode: "paper", brokerConnected: false, liveTradingAvailable: false, paymentsEnabled: false, withdrawalsEnabled: false, razorpayMode: "test", razorpayKeyId: null });
  const [isWindowOpen, setIsWindowOpen] = useState(false);
  const [isPaymentStarting, setIsPaymentStarting] = useState(false);
  const [pendingPayment, setPendingPayment] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem("pendingPaymentVerification") || "null");
    } catch {
      return null;
    }
  });

  async function fetchTransactions() {
    try {
      const token = localStorage.getItem("token");
      const res = await axios.get(`${API_URL}/payment/transactions`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setTransactions(res.data);
    } catch {
      console.error("Failed to load transactions");
    }
  }

  const verifyDeposit = async (payment) => {
    setPendingPayment(payment);
    try {
      try {
        sessionStorage.setItem("pendingPaymentVerification", JSON.stringify(payment));
      } catch (storageError) {
        console.warn("Could not persist payment verification for retry:", storageError);
      }
      const verifyRes = await axios.post(`${API_URL}/payment/verify-payment`, {
        razorpay_order_id: payment.razorpay_order_id,
        razorpay_payment_id: payment.razorpay_payment_id,
        razorpay_signature: payment.razorpay_signature,
      }, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` }
      });
      updateBalance(verifyRes.data.newBalance);
      toast.success(`Added ₹${payment.amount} in Razorpay test funds.`);
      try {
        sessionStorage.removeItem("pendingPaymentVerification");
      } catch (storageError) {
        console.warn("Could not clear saved payment verification:", storageError);
      }
      setPendingPayment(null);
      fetchTransactions();
    } catch (error) {
      toast.error(error.response?.data?.message || "Payment verification failed. You can retry it here.");
    }
  };

  const handleDeposit = async (amount) => {
    if (!platformConfig.paymentsEnabled || !platformConfig.razorpayKeyId) {
      toast.error("Razorpay test checkout is not configured on this deployment.");
      return;
    }

    setIsPaymentStarting(true);
    try {
      await loadRazorpay();
      const { data: order } = await axios.post(`${API_URL}/payment/create-order`, { amount }, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });

      const checkout = new window.Razorpay({
        key: platformConfig.razorpayKeyId,
        amount: order.amount,
        currency: order.currency || "INR",
        name: "Swayam Capital",
        description: "Razorpay test payment for a virtual paper-trading balance",
        order_id: order.id,
        handler: (response) => verifyDeposit({ ...response, amount: order.amount / 100 }),
        prefill: {
          name: user.name || "",
          email: user.email || "",
          contact: user.phone || "",
        },
        theme: { color: "#4caf50" },
      });
      checkout.on("payment.failed", () => toast.error("Razorpay test payment failed."));
      checkout.open();
    } catch (error) {
      console.error("Razorpay test checkout failed to start:", error);
      toast.error(error.response?.data?.message || "Could not start Razorpay test checkout.");
    } finally {
      setIsPaymentStarting(false);
    }
  };

  const handleTransaction = (amount, type) => {
    if (type !== "deposit") {
      toast.error("Withdrawals are unavailable because this is a virtual paper-trading balance.");
      return;
    }
    setIsWindowOpen(false);
    handleDeposit(amount);
  };

  useEffect(() => {
    axios.get(`${API_URL}/config`).then(({ data }) => setPlatformConfig(data)).catch(() => {});
    const token = localStorage.getItem("token");
    axios.get(`${API_URL}/payment/transactions`, {
      headers: { Authorization: `Bearer ${token}` }
    }).then((res) => setTransactions(res.data))
      .catch(() => console.error("Failed to load transactions"));
  }, [user.walletBalance]);

  return (
    <div style={{ padding: "30px 40px", maxWidth: "1200px", margin: "0 auto" }}>

      {isWindowOpen && (
        <FundsWindow
          type="deposit"
          closeWindow={() => setIsWindowOpen(false)}
          handleTransaction={handleTransaction}
        />
      )}

      {pendingPayment && (
        <div role="alert" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px", marginBottom: "20px", padding: "14px 18px", border: "1px solid #ff9800", borderRadius: "4px", color: "#cecece" }}>
          <span>We couldn’t confirm your ₹{pendingPayment.amount} deposit yet. Retry verification to update your wallet.</span>
          <button type="button" onClick={() => verifyDeposit(pendingPayment)} style={{ background: "#ff9800", color: "#111", border: 0, borderRadius: "3px", padding: "8px 12px", cursor: "pointer" }}>Retry verification</button>
        </div>
      )}

      <div role="status" style={{ marginBottom: "20px", padding: "14px 18px", border: "1px solid #4184f3", borderRadius: "4px", background: "rgba(65, 132, 243, 0.08)", color: "#cecece", fontSize: "13px" }}>
        <strong style={{ color: "#8ab4ff" }}>{platformConfig.tradingMode === "paper" ? "Paper trading account" : "Trading account"}</strong>
        <div style={{ marginTop: "5px", color: "#aaa" }}>
          {platformConfig.brokerConnected ? "This balance is synchronized with your broker." : "This is a simulated balance. No broker is connected, so orders are not sent anywhere."} {platformConfig.paymentsEnabled ? "Razorpay is in test mode; successful test payments add virtual funds only." : "Razorpay checkout is unavailable until test mode and test credentials are configured."} Withdrawals are disabled.
        </div>
      </div>

      {/* Top Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid #2b2b2b", paddingBottom: "20px", marginBottom: "30px" }}>
        <div style={{ display: "flex", gap: "20px", fontSize: "13px", color: "#cecece" }}>
          <span style={{ color: "#ff5722", borderBottom: "2px solid #ff5722", paddingBottom: "20px", marginBottom: "-22px", fontWeight: "500" }}>Funds</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "15px" }}>
          <span style={{ fontSize: "11px", color: "#888" }}>Razorpay test checkout</span>
          <button type="button" disabled={!platformConfig.paymentsEnabled || isPaymentStarting} onClick={() => setIsWindowOpen(true)} style={{ backgroundColor: "#4caf50", color: "#fff", border: "none", padding: "8px 15px", borderRadius: "3px", cursor: platformConfig.paymentsEnabled ? "pointer" : "not-allowed", fontSize: "13px", fontWeight: "500", opacity: platformConfig.paymentsEnabled ? 1 : 0.55 }}>
            <i className="fa-solid fa-plus" style={{ marginRight: "5px" }} /> {isPaymentStarting ? "Opening checkout…" : "Add test funds"}
          </button>
        </div>
      </div>

      {/* Main Grid */}
      <div style={{ display: "flex", gap: "80px", marginBottom: "60px" }}>
        
        {/* Equity Column */}
        <div style={{ flex: 1 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "20px" }}>
             <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                 <i className="fa-solid fa-chart-pie" style={{ color: "#888" }}></i>
                 <h3 style={{ fontSize: "1rem", color: "#cecece", fontWeight: "400" }}>Equity</h3>
             </div>
             <span style={{ fontSize: "11px", color: "#4184f3", cursor: "pointer" }}><i className="fa-solid fa-circle-info"></i> View statement</span>
          </div>

          <RowItem label="Virtual available margin" value={Number(user.walletBalance).toLocaleString('en-IN', {minimumFractionDigits: 2})} isBlue={true} />
          <RowItem label="Used margin" value={Number(user.usedMargin || 0).toLocaleString('en-IN', {minimumFractionDigits: 2})} />
          <RowItem label="Virtual available balance" value={Number(user.walletBalance).toLocaleString('en-IN', {minimumFractionDigits: 2})} />
          <div style={{ height: "20px" }}></div>
          <RowItem label="Opening balance" value={Number(user.walletBalance + (user.usedMargin || 0) + (user.reservedFunds || 0)).toLocaleString('en-IN', {minimumFractionDigits: 2})} />
        </div>

        {/* Commodity Column */}
        <div style={{ flex: 1 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "20px" }}>
             <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                 <i className="fa-solid fa-droplet" style={{ color: "#888" }}></i>
                 <h3 style={{ fontSize: "1rem", color: "#cecece", fontWeight: "400" }}>Commodity</h3>
             </div>
             <span style={{ fontSize: "11px", color: "#4184f3", cursor: "pointer" }}><i className="fa-solid fa-circle-info"></i> View statement</span>
          </div>
          <RowItem label="Available margin" value="0.00" />
          <RowItem label="Used margin" value="0.00" />
          <RowItem label="Available cash" value="0.00" />
        </div>
      </div>

      {/* Transaction History Table */}
      <h3 style={{ fontSize: "1.1rem", fontWeight: "400", color: "#cecece", marginBottom: "20px" }}>Recent Transactions</h3>
      
      {transactions.length === 0 ? (
          <div style={{ color: "#888", fontSize: "13px", textAlign: "center", padding: "20px", border: "1px dashed #2b2b2b" }}>
              No recent transactions
          </div>
      ) : (
        <div className="order-table">
          <table>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>Date</th>
                <th style={{ textAlign: "left" }}>Transaction ID</th>
                <th style={{ textAlign: "left" }}>Type</th>
                <th style={{ textAlign: "right" }}>Amount</th>
                <th style={{ textAlign: "right" }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((txn, index) => (
                <tr key={index}>
                  <td style={{ textAlign: "left", color: "#888" }}>{new Date(txn.date || txn.createdAt).toLocaleString()}</td>
                  <td style={{ textAlign: "left", color: "#cecece" }}>{txn.transactionId || "-"}</td>
                  <td style={{ textAlign: "left" }}>
                      <span style={{ 
                          color: txn.type === "DEPOSIT" ? "#4caf50" : "#df514d", 
                          fontWeight: "500",
                          fontSize: "11px",
                          background: txn.type === "DEPOSIT" ? "rgba(76, 175, 80, 0.1)" : "rgba(223, 81, 77, 0.1)",
                          padding: "3px 6px",
                          borderRadius: "3px"
                      }}>
                          {txn.type}
                      </span>
                  </td>
                  <td style={{ textAlign: "right", color: "#cecece", fontWeight: "500" }}>₹{txn.amount.toFixed(2)}</td>
                  <td style={{ textAlign: "right", color: "#4caf50", fontSize: "11px" }}>{txn.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

    </div>
  );
};

export default Funds;
