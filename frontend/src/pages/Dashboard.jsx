import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { io } from "socket.io-client";
import { API_URL, WS_URL } from "../config";
import { UserContext } from "../context/UserContextValue";
import { useMarketData } from "../hooks/useMarketData";
import PortfolioHistory from "../components/PortfolioHistory";
import "./Dashboard.css";

const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const formatCurrency = (amount) => currency.format(Number(amount) || 0);

const Dashboard = () => {
  const { user } = useContext(UserContext);
  const { marketData, isConnected } = useMarketData();
  const [holdings, setHoldings] = useState([]);
  const [holdingsLoading, setHoldingsLoading] = useState(true);
  const [holdingsError, setHoldingsError] = useState(false);
  const [activity, setActivity] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState(false);

  const fetchHoldings = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) {
      setHoldings([]);
      setHoldingsLoading(false);
      return;
    }

    try {
      const response = await axios.get(`${API_URL}/allHoldings`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setHoldings(Array.isArray(response.data) ? response.data : []);
      setHoldingsError(false);
    } catch (error) {
      console.error("Could not load dashboard holdings:", error);
      setHoldingsError(true);
    } finally {
      setHoldingsLoading(false);
    }
  }, []);

  const fetchActivity = useCallback(async ({ showLoading = true } = {}) => {
    const token = localStorage.getItem("token");
    if (!token) {
      setActivity([]);
      setActivityLoading(false);
      return;
    }

    if (showLoading) setActivityLoading(true);
    const headers = { Authorization: `Bearer ${token}` };
    const [ordersResult, transactionsResult] = await Promise.allSettled([
      axios.get(`${API_URL}/allOrders`, { headers }),
      axios.get(`${API_URL}/payment/transactions`, { headers }),
    ]);

    const hasError = ordersResult.status === "rejected" || transactionsResult.status === "rejected";
    const orders = ordersResult.status === "fulfilled" && Array.isArray(ordersResult.value.data)
      ? ordersResult.value.data.map((order) => ({
        id: `order-${order._id}`,
        kind: "order",
        date: order.updatedAt || order.createdAt,
        title: `${order.mode === "SELL" ? "Sold" : "Bought"} ${order.name || "stock"}`,
        detail: `${Number(order.qty) || 0} shares · ${order.orderType === "GTT" ? "GTT" : "Limit"} order`,
        status: order.status || "Pending",
        amount: Number(order.price) * (Number(order.qty) || 0),
        mode: order.mode,
      }))
      : [];
    const transactions = transactionsResult.status === "fulfilled" && Array.isArray(transactionsResult.value.data)
      ? transactionsResult.value.data.map((transaction) => ({
        id: `transaction-${transaction._id || transaction.transactionId}`,
        kind: "transaction",
        date: transaction.date || transaction.createdAt,
        title: transaction.type === "WITHDRAW" ? "Funds withdrawn" : "Funds added",
        detail: transaction.transactionId ? `Ref. ${transaction.transactionId}` : "Wallet transaction",
        status: transaction.status || "Completed",
        amount: Number(transaction.amount) || 0,
        mode: transaction.type,
      }))
      : [];

    setActivity([...orders, ...transactions]
      .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
      .slice(0, 8));
    setActivityError(hasError);
    setActivityLoading(false);
  }, []);

  useEffect(() => {
    fetchHoldings();
    fetchActivity();

    const socket = io(WS_URL, {
      transports: ["websocket"],
      auth: { token: localStorage.getItem("token") },
    });
    socket.on("order-updated", fetchHoldings);
    socket.on("order-updated", () => fetchActivity({ showLoading: false }));

    return () => {
      socket.off("order-updated", fetchHoldings);
      socket.disconnect();
    };
  }, [fetchActivity, fetchHoldings]);

  const tableData = useMemo(() => holdings.map((holding) => {
    const liveQuote = marketData.find((quote) => quote.name === holding.name);
    const currentPrice = Number(liveQuote?.price ?? holding.price ?? holding.avg) || 0;
    const qty = Number(holding.qty) || 0;
    const avg = Number(holding.avg) || 0;
    const invested = avg * qty;
    const currentValue = currentPrice * qty;

    return {
      ...holding,
      qty,
      avg,
      currentPrice,
      invested,
      currentValue,
      pnl: currentValue - invested,
    };
  }), [holdings, marketData]);

  const totals = useMemo(() => tableData.reduce((result, holding) => ({
    invested: result.invested + holding.invested,
    currentValue: result.currentValue + holding.currentValue,
    pnl: result.pnl + holding.pnl,
  }), { invested: 0, currentValue: 0, pnl: 0 }), [tableData]);

  const walletBalance = Number(user?.walletBalance) || 0;
  const totalAccountValue = walletBalance + totals.currentValue;
  const pnlPercent = totals.invested > 0 ? (totals.pnl / totals.invested) * 100 : 0;
  const formattedName = user?.name || (user?.email ? user.email.split("@")[0] : "there");
  const investmentShare = totals.currentValue > 0
    ? Math.min(100, (totals.invested / totals.currentValue) * 100)
    : 0;

  return (
    <main className="dashboard-page">
      <header className="dashboard-header">
        <div>
          <p className="dashboard-eyebrow">OVERVIEW</p>
          <h1>Hi, {formattedName.charAt(0).toUpperCase() + formattedName.slice(1)}</h1>
          <p className="dashboard-subtitle">Here’s how your account is doing.</p>
        </div>
        <div className={`dashboard-market-status ${isConnected ? "is-live" : "is-offline"}`}>
          <span aria-hidden="true" />
          {isConnected ? "Yahoo Finance · informational quotes" : "Connecting to quote feed"}
        </div>
      </header>

      <section className="dashboard-metrics" aria-label="Account summary">
        <article className="dashboard-metric dashboard-metric-primary">
          <p>Total account value</p>
          <strong>{formatCurrency(totalAccountValue)}</strong>
          <span>Virtual cash balance plus current holdings</span>
        </article>
        <article className="dashboard-metric">
          <p>Virtual cash</p>
          <strong>{formatCurrency(walletBalance)}</strong>
          <Link to="/funds">View funds <span aria-hidden="true">→</span></Link>
        </article>
        <article className="dashboard-metric">
          <p>Invested</p>
          <strong>{formatCurrency(totals.invested)}</strong>
          <Link to="/holdings">View holdings <span aria-hidden="true">→</span></Link>
        </article>
      </section>

      <PortfolioHistory />

      <section className="dashboard-panel dashboard-performance">
        <div className="dashboard-section-heading">
          <div>
            <h2>Holdings performance</h2>
          <p>Paper portfolio value based on average purchase price and latest available quotes.</p>
          </div>
          <Link to="/holdings" className="dashboard-text-link">All holdings <span aria-hidden="true">→</span></Link>
        </div>

        {holdingsLoading ? (
          <div className="dashboard-message" role="status">Loading your portfolio…</div>
        ) : holdingsError ? (
          <div className="dashboard-message dashboard-error" role="alert">
            <span>We couldn’t load your holdings.</span>
            <button type="button" onClick={() => { setHoldingsLoading(true); fetchHoldings(); }}>Try again</button>
          </div>
        ) : tableData.length === 0 ? (
          <div className="dashboard-message dashboard-empty">
            <p>You don’t have any holdings yet.</p>
            <span>Add a stock from your watchlist to see your portfolio performance here.</span>
          </div>
        ) : (
          <>
            <div className="dashboard-performance-summary">
              <div>
                <span>Current value</span>
                <strong>{formatCurrency(totals.currentValue)}</strong>
              </div>
              <div>
                <span>Total P&amp;L</span>
                <strong className={totals.pnl >= 0 ? "dashboard-profit" : "dashboard-loss"}>
                  {totals.pnl > 0 ? "+" : ""}{formatCurrency(totals.pnl)}
                  <small> ({pnlPercent.toFixed(2)}%)</small>
                </strong>
              </div>
            </div>

            <div className="dashboard-value-bar" aria-label="Investment compared with current value">
              <div style={{ width: `${investmentShare}%` }} />
            </div>
            <div className="dashboard-value-legend">
              <span><i className="dashboard-legend-current" />Current value</span>
              <span><i className="dashboard-legend-invested" />Invested amount</span>
            </div>

            <div className="dashboard-holdings-list">
              {tableData.slice(0, 5).map((holding) => (
                <div className="dashboard-holding-row" key={holding._id || holding.name}>
                  <div>
                    <strong>{holding.name}</strong>
                    <span>{holding.qty} shares · Avg. {formatCurrency(holding.avg)}</span>
                  </div>
                  <div className="dashboard-holding-value">
                    <strong>{formatCurrency(holding.currentValue)}</strong>
                    <span className={holding.pnl >= 0 ? "dashboard-profit" : "dashboard-loss"}>
                      {holding.pnl > 0 ? "+" : ""}{formatCurrency(holding.pnl)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            {tableData.length > 5 && (
              <Link to="/holdings" className="dashboard-more-link">See all {tableData.length} holdings</Link>
            )}
          </>
        )}
      </section>

      <section className="dashboard-panel dashboard-activity">
        <div className="dashboard-section-heading">
          <div>
            <h2>Recent activity</h2>
            <p>Your latest orders and wallet transactions.</p>
          </div>
          <div className="dashboard-activity-links">
            <Link to="/orders" className="dashboard-text-link">Orders <span aria-hidden="true">→</span></Link>
            <Link to="/funds" className="dashboard-text-link">Funds <span aria-hidden="true">→</span></Link>
          </div>
        </div>

        {activityLoading ? (
          <div className="dashboard-message" role="status">Loading recent activity…</div>
        ) : activity.length === 0 && activityError ? (
          <div className="dashboard-message dashboard-error" role="alert">
            <span>We couldn’t load recent activity.</span>
            <button type="button" onClick={() => fetchActivity()}>Try again</button>
          </div>
        ) : activity.length === 0 ? (
          <div className="dashboard-message dashboard-empty">
            <p>No account activity yet.</p>
            <span>Your orders and wallet transactions will show here.</span>
          </div>
        ) : (
          <>
            {activityError && (
              <p className="dashboard-activity-notice" role="status">
                Some activity could not be loaded. <button type="button" onClick={() => fetchActivity()}>Retry</button>
              </p>
            )}
            <div className="dashboard-activity-list">
              {activity.map((item) => {
                const isOrder = item.kind === "order";
                const isPositive = item.mode === "BUY" || item.mode === "DEPOSIT";
                const destination = isOrder ? "/orders" : "/funds";
                const date = item.date && !Number.isNaN(new Date(item.date).getTime())
                  ? new Date(item.date).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
                  : "Date unavailable";

                return (
                  <Link className="dashboard-activity-row" to={destination} key={item.id}>
                    <span className={`dashboard-activity-icon ${isOrder ? "is-order" : "is-funds"}`} aria-hidden="true">
                      {isOrder ? (item.mode === "SELL" ? "↗" : "↙") : (item.mode === "WITHDRAW" ? "−" : "+")}
                    </span>
                    <span className="dashboard-activity-main">
                      <strong>{item.title}</strong>
                      <span>{item.detail}</span>
                    </span>
                    <span className="dashboard-activity-meta">
                      <span className={`dashboard-activity-status status-${String(item.status).toLowerCase()}`}>{item.status}</span>
                      <span>{date}</span>
                    </span>
                    <span className="dashboard-activity-amount">
                      {isOrder ? `${formatCurrency(item.amount)} total` : `${isPositive ? "+" : "−"}${formatCurrency(item.amount)}`}
                    </span>
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </section>
    </main>
  );
};

export default Dashboard;
