import React, { useCallback, useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { io } from "socket.io-client";
import { API_URL, WS_URL } from "../config";
import { UserContext } from "../context/UserContextValue";
import { useMarketData } from "../hooks/useMarketData";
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

  useEffect(() => {
    fetchHoldings();

    const socket = io(WS_URL, {
      transports: ["websocket"],
      auth: { token: localStorage.getItem("token") },
    });
    socket.on("order-updated", fetchHoldings);

    return () => {
      socket.off("order-updated", fetchHoldings);
      socket.disconnect();
    };
  }, [fetchHoldings]);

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
          {isConnected ? "Market feed connected" : "Connecting to market feed"}
        </div>
      </header>

      <section className="dashboard-metrics" aria-label="Account summary">
        <article className="dashboard-metric dashboard-metric-primary">
          <p>Total account value</p>
          <strong>{formatCurrency(totalAccountValue)}</strong>
          <span>Cash balance plus current holdings</span>
        </article>
        <article className="dashboard-metric">
          <p>Available cash</p>
          <strong>{formatCurrency(walletBalance)}</strong>
          <Link to="/funds">View funds <span aria-hidden="true">→</span></Link>
        </article>
        <article className="dashboard-metric">
          <p>Invested</p>
          <strong>{formatCurrency(totals.invested)}</strong>
          <Link to="/holdings">View holdings <span aria-hidden="true">→</span></Link>
        </article>
      </section>

      <section className="dashboard-panel dashboard-performance">
        <div className="dashboard-section-heading">
          <div>
            <h2>Holdings performance</h2>
            <p>Based on your average purchase price and latest available quotes.</p>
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
    </main>
  );
};

export default Dashboard;
