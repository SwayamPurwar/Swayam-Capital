import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { API_URL } from "../config";

const RANGES = ["1D", "1W", "1M", "3M", "1Y", "ALL"];
const money = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
const preciseMoney = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const PortfolioHistory = () => {
  const [range, setRange] = useState("1M");
  const [snapshots, setSnapshots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [activePointIndex, setActivePointIndex] = useState(null);

  useEffect(() => {
    let active = true;
    axios.get(`${API_URL}/portfolio/history`, {
      params: { range },
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
    })
      .then(({ data }) => {
        if (!active) return;
        setSnapshots(Array.isArray(data) ? data : []);
        setError(false);
      })
      .catch((requestError) => {
        if (!active) return;
        console.error("Could not load portfolio history:", requestError);
        setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [range, reloadKey]);

  const chart = useMemo(() => {
    const validSnapshots = snapshots.filter((snapshot) =>
      Number.isFinite(Number(snapshot.totalValue)) && !Number.isNaN(new Date(snapshot.time).getTime())
    );
    if (validSnapshots.length < 2) return null;

    const values = validSnapshots.map((snapshot) => Number(snapshot.totalValue));
    const min = Math.min(...values);
    const max = Math.max(...values);
    const padding = max === min ? Math.max(max * 0.01, 1) : (max - min) * 0.12;
    const lower = Math.max(0, min - padding);
    const upper = max + padding;
    const width = 720;
    const height = 210;
    const left = 8;
    const right = width - 8;
    const top = 12;
    const bottom = height - 12;
    const points = validSnapshots.map((snapshot, index) => ({
      x: left + (index / (validSnapshots.length - 1)) * (right - left),
      y: bottom - ((Number(snapshot.totalValue) - lower) / (upper - lower)) * (bottom - top),
      value: Number(snapshot.totalValue),
      cashBalance: Number(snapshot.cashBalance) || 0,
      holdingsValue: Number(snapshot.holdingsValue) || 0,
      investedValue: Number(snapshot.investedValue) || 0,
      time: new Date(snapshot.time),
    }));
    const line = points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
    const area = `${line} L${points.at(-1).x.toFixed(1)},${bottom} L${points[0].x.toFixed(1)},${bottom} Z`;
    const first = points[0];
    const last = points.at(-1);

    return { points, line, area, first, last, change: last.value - first.value };
  }, [snapshots]);

  const selectPointAtClientX = (clientX, svg) => {
    if (!chart || !svg) return;
    const bounds = svg.getBoundingClientRect();
    if (!bounds.width) return;
    const proportion = Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width));
    setActivePointIndex(Math.round(proportion * (chart.points.length - 1)));
  };

  const handleChartKeyDown = (event) => {
    if (!chart) return;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = activePointIndex ?? chart.points.length - 1;
    if (event.key === "Home") setActivePointIndex(0);
    else if (event.key === "End") setActivePointIndex(chart.points.length - 1);
    else if (event.key === "ArrowLeft") setActivePointIndex(Math.max(0, currentIndex - 1));
    else setActivePointIndex(Math.min(chart.points.length - 1, currentIndex + 1));
  };

  const activePoint = chart && activePointIndex !== null
    ? chart.points[activePointIndex]
    : null;

  const formatTime = (date) => date.toLocaleString("en-IN", range === "1D"
    ? { hour: "2-digit", minute: "2-digit" }
    : { day: "numeric", month: "short" });

  return (
    <section className="dashboard-panel dashboard-history" aria-labelledby="portfolio-history-heading">
      <div className="dashboard-section-heading">
        <div>
          <h2 id="portfolio-history-heading">Portfolio history</h2>
          <p>Hourly account value snapshots during Indian market hours.</p>
        </div>
        <div className="dashboard-history-ranges" role="group" aria-label="Portfolio history range">
          {RANGES.map((item) => (
            <button
              type="button"
              key={item}
              className={range === item ? "is-active" : ""}
              aria-pressed={range === item}
              onClick={() => {
                setLoading(true);
                setActivePointIndex(null);
                setRange(item);
              }}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="dashboard-message" role="status">Loading portfolio history…</div>
      ) : error ? (
        <div className="dashboard-message dashboard-error" role="alert">
          <span>Couldn’t load portfolio history.</span>
          <button type="button" onClick={() => {
            setLoading(true);
            setReloadKey((current) => current + 1);
          }}>Try again</button>
        </div>
      ) : !chart ? (
        <div className="dashboard-history-empty">
          <div className="dashboard-history-empty-mark" aria-hidden="true">↗</div>
          <div>
            <strong>{snapshots.length === 0 ? "Your history starts here" : "Collecting more history"}</strong>
            <p>
              {snapshots.length === 0
                ? "Portfolio snapshots are saved hourly during market hours. The chart will appear after two snapshots are collected."
                : "A second hourly snapshot is needed to draw your portfolio trend."}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="dashboard-history-total">
            <strong>{money.format(chart.last.value)}</strong>
            <span className={chart.change >= 0 ? "dashboard-profit" : "dashboard-loss"}>
              {chart.change > 0 ? "+" : ""}{money.format(chart.change)} since first snapshot
            </span>
          </div>
          <div className="dashboard-history-plot">
            <svg
              viewBox="0 0 720 210"
              role="img"
              tabIndex={0}
              aria-label={`Portfolio history chart. Use left and right arrow keys to inspect ${chart.points.length} hourly snapshots.`}
              preserveAspectRatio="none"
              onKeyDown={handleChartKeyDown}
              onPointerMove={(event) => {
                if (event.pointerType === "mouse") selectPointAtClientX(event.clientX, event.currentTarget);
              }}
              onPointerDown={(event) => selectPointAtClientX(event.clientX, event.currentTarget)}
              onPointerLeave={(event) => {
                if (event.pointerType === "mouse") setActivePointIndex(null);
              }}
              onBlur={() => setActivePointIndex(null)}
            >
              <defs>
                <linearGradient id="portfolio-history-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#5b91f3" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#5b91f3" stopOpacity="0.01" />
                </linearGradient>
              </defs>
              <path d={chart.area} fill="url(#portfolio-history-fill)" />
              <path d={chart.line} fill="none" stroke="#72a4f7" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              {activePoint && <line x1={activePoint.x} x2={activePoint.x} y1="8" y2="198" stroke="#8298b8" strokeDasharray="3 4" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
              <circle cx={(activePoint || chart.last).x} cy={(activePoint || chart.last).y} r={activePoint ? "5" : "4"} fill="#a8c7ff" />
            </svg>
            {activePoint && (
              <div
                className={`dashboard-chart-tooltip ${activePoint.y < 112 ? "is-below" : ""}`}
                role="status"
                style={{
                  left: `${Math.max(12, Math.min(88, (activePoint.x / 720) * 100))}%`,
                  top: `${(activePoint.y / 210) * 100}%`,
                }}
              >
                <strong>{activePoint.time.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</strong>
                <span><span>Account value</span>{preciseMoney.format(activePoint.value)}</span>
                <span><span>Cash</span>{preciseMoney.format(activePoint.cashBalance)}</span>
                <span><span>Holdings</span>{preciseMoney.format(activePoint.holdingsValue)}</span>
                <span><span>Invested</span>{preciseMoney.format(activePoint.investedValue)}</span>
              </div>
            )}
          </div>
          <div className="dashboard-history-axis">
            <span>{formatTime(chart.first.time)}</span>
            <span>{formatTime(chart.last.time)}</span>
          </div>
        </>
      )}
    </section>
  );
};

export default PortfolioHistory;
