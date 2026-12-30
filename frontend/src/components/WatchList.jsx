import React, { useState, useEffect } from "react";
import { Tooltip, Grow } from "@mui/material";
import { 
  BarChartOutlined, 
  KeyboardArrowDown, 
  KeyboardArrowUp, 
  MoreHoriz,
  Add,
  Delete // ✅ Import Delete Icon
} from "@mui/icons-material";
import { io } from "socket.io-client"; 
import { API_URL, WS_URL } from "../config";
import axios from "axios";
import { toast } from "react-toastify"; 
import OrderWindow from "./OrderWindow"; 
import CandleStickChart from "./CandleStickChart";
import "./WatchList.css";

const WatchList = () => {
  const [watchlist, setWatchlist] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchState, setSearchState] = useState({ query: "", results: [], loading: false });
  
  const [isBuyWindowOpen, setIsBuyWindowOpen] = useState(false);
  const [isSellWindowOpen, setIsSellWindowOpen] = useState(false);
  const [isChartOpen, setIsChartOpen] = useState(false); 
  const [selectedStockUID, setSelectedStockUID] = useState("");
  const [selectedPrice, setSelectedPrice] = useState(0);

  // 1. Fetch USER Watchlist
  const fetchWatchlist = async () => {
    try {
      const token = localStorage.getItem("token");
      if (!token) return;

      const res = await axios.get(`${API_URL}/market/my-watchlist`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setWatchlist(res.data);
    } catch (err) {
      console.error("Error fetching watchlist", err);
    }
  };

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) {
      axios.get(`${API_URL}/market/my-watchlist`, {
        headers: { Authorization: `Bearer ${token}` }
      }).then((res) => setWatchlist(res.data))
        .catch((err) => console.error("Error fetching watchlist", err));
    }
    
    const socket = io(WS_URL);
    socket.on("market-data", (data) => {
       setWatchlist(prevList => prevList.map(item => {
          const updatedItem = data.find(d => d.name === item.name);
          return updatedItem ? updatedItem : item;
       }));
       
       setSearchState(prev => ({
         ...prev,
         results: prev.results.map(searchedItem => {
           const liveUpdate = data.find(d => d.name === searchedItem.name);
           return liveUpdate ? liveUpdate : searchedItem;
         }),
       }));
    });

    return () => socket.disconnect();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const query = searchQuery.trim();

    const delayDebounceFn = setTimeout(() => {
      if (query.length > 1) {
        setSearchState({ query, results: [], loading: true });
        axios.get(`${API_URL}/market/search`, { params: { q: query }, signal: controller.signal })
          .then(res => {
            setSearchState({ query, results: res.data, loading: false });
          })
          .catch(err => {
            if (err.code !== "ERR_CANCELED") {
              console.error("Search Error", err);
              setSearchState({ query, results: [], loading: false });
            }
          });
      } else {
        setSearchState({ query, results: [], loading: false });
      }
    }, 500); 

    return () => {
      clearTimeout(delayDebounceFn);
      controller.abort();
    };
  }, [searchQuery]);

  // 2. Add to Watchlist Handler
  const handleAddToWatchlist = async (symbol) => {
    try {
      const token = localStorage.getItem("token");
      await axios.post(`${API_URL}/market/watchlist/add`, 
        { symbol }, 
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success(`${symbol} added to watchlist`);
      fetchWatchlist(); 
      setSearchQuery(""); 
      setSearchState({ query: "", results: [], loading: false });
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to add");
    }
  };

  // ✅ 3. Remove from Watchlist Handler
  const handleRemoveFromWatchlist = async (symbol) => {
    try {
      const token = localStorage.getItem("token");
      await axios.post(`${API_URL}/market/watchlist/remove`, 
        { symbol }, 
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.info(`${symbol} removed`);
      fetchWatchlist(); // Refresh list immediately
    } catch (err) {
      console.error("Failed to remove watchlist item", err);
      toast.error("Failed to remove");
    }
  };

  const handleBuyClick = (uid, currentPrice) => {
    setSelectedStockUID(uid); setSelectedPrice(currentPrice); 
    setIsBuyWindowOpen(true); setIsSellWindowOpen(false); setIsChartOpen(false);
  };
  const handleSellClick = (uid, currentPrice) => {
    setSelectedStockUID(uid); setSelectedPrice(currentPrice);
    setIsSellWindowOpen(true); setIsBuyWindowOpen(false); setIsChartOpen(false);
  };
  const handleChartClick = (uid) => {
    setSelectedStockUID(uid);
    setIsChartOpen(true); setIsBuyWindowOpen(false); setIsSellWindowOpen(false);
  };
  const handleCloseWindows = () => {
    setIsBuyWindowOpen(false); setIsSellWindowOpen(false); setIsChartOpen(false);
  };

  const normalizedSearchQuery = searchQuery.trim();
  const isSearchQueryActive = normalizedSearchQuery.length > 1;
  const searchResults = searchState.query === normalizedSearchQuery ? searchState.results : [];
  const isSearching = isSearchQueryActive && (searchState.query !== normalizedSearchQuery || searchState.loading);
  const displayList = isSearchQueryActive ? searchResults : watchlist;

  return (
    <div className="watchlist-sub-container">
      {isBuyWindowOpen && <OrderWindow uid={selectedStockUID} currentPrice={selectedPrice} closeWindow={handleCloseWindows} mode="BUY" />}
      {isSellWindowOpen && <OrderWindow uid={selectedStockUID} currentPrice={selectedPrice} closeWindow={handleCloseWindows} mode="SELL" />}
      {isChartOpen && <CandleStickChart uid={selectedStockUID} closeChart={handleCloseWindows} />}

      <div className="search-container">
        <input 
          type="text" 
          placeholder="Search & Add (e.g. RELIANCE, TCS)" 
          className="search" 
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <span className="counts">{watchlist.length} / 50</span>
      </div>
      <p style={{ fontSize: "11px", color: "#888", margin: "8px 0 12px" }}>
        Paper orders use Yahoo Finance quotes, which may be delayed. No orders are sent to a broker.
      </p>

      <ul className="list">
        {isSearching ? (
           <li style={{ padding: "20px", textAlign: "center", color: "#888", borderBottom: "none" }}>Searching Market...</li>
        ) : displayList.length === 0 && isSearchQueryActive ? (
           <li style={{ padding: "20px", textAlign: "center", color: "#888", borderBottom: "none" }}>No stocks found for "{searchQuery}"</li>
        ) : (
          displayList.map((stock, index) => {
            const isInWatchlist = watchlist.some(w => w.name === stock.name);
            const canPaperTrade = stock.isPaperTradeable;

            return (
              <li key={index}>
                <div className="item">
                  <p className={stock.isDown ? "loss" : "profit"}>{stock.name}</p>
                  <span style={{fontSize: "9px", color: "#666", marginLeft: "5px", border: "1px solid #333", padding: "1px 3px", borderRadius: "2px"}}>
                    {stock.exchange || "NSE"}
                  </span>
                </div>
                
                <div className="item">
                  <span className="percent">{stock.percent}</span>
                  {stock.isDown ? <KeyboardArrowDown style={{fontSize:"14px", color:"#df514d"}}/> : <KeyboardArrowUp style={{fontSize:"14px", color:"#4caf50"}}/>} 
                  <span className={`price ${stock.isDown ? "loss" : "profit"}`} title={`${stock.quoteSource || "Quote source unavailable"} · ${stock.quoteStatus || "No verified execution quote"}${stock.quoteTime ? ` · ${new Date(stock.quoteTime).toLocaleString()}` : ""}`}>
                    {Number(stock.price || 0).toFixed(2)}
                  </span>
                </div>

                <div className="actions">
                    {/* CASE 1: Searching + Not in List -> ADD BUTTON */}
                    {isSearchQueryActive && !isInWatchlist ? (
                        <Tooltip title="Add to Watchlist" placement="top" arrow TransitionComponent={Grow}>
                        <button className="action-btn" style={{backgroundColor: "#4caf50", color: "#fff"}} onClick={() => handleAddToWatchlist(stock.symbol || stock.name)}>
                               <Add style={{ fontSize: "16px" }}/>
                            </button>
                        </Tooltip>
                    ) : (
                      <>
                        <Tooltip title={canPaperTrade ? "Paper buy (quote may be delayed)" : (stock.quoteStatus || "Waiting for a fresh regular-session quote")} placement="top" arrow TransitionComponent={Grow}>
                            <span>
                              <button className="action-btn buy-btn" disabled={!canPaperTrade} onClick={() => handleBuyClick(stock.name, stock.price)}>B</button>
                            </span>
                        </Tooltip>
                        <Tooltip title={canPaperTrade ? "Paper sell (quote may be delayed)" : (stock.quoteStatus || "Waiting for a fresh regular-session quote")} placement="top" arrow TransitionComponent={Grow}>
                            <span>
                              <button className="action-btn sell-btn" disabled={!canPaperTrade} onClick={() => handleSellClick(stock.name, stock.price)}>S</button>
                            </span>
                        </Tooltip>
                        <Tooltip title="Analytics (A)" placement="top" arrow TransitionComponent={Grow}>
                            <button className="action-btn" onClick={() => handleChartClick(stock.name)}><BarChartOutlined className="icon"/></button>
                        </Tooltip>
                        
                        {/* ✅ CASE 2: Already in Watchlist -> REMOVE BUTTON */}
                        <Tooltip title="Remove" placement="top" arrow TransitionComponent={Grow}>
                            <button className="action-btn" style={{color: "#df514d"}} onClick={() => handleRemoveFromWatchlist(stock.symbol || stock.name)}>
                               <Delete className="icon" style={{color: "#df514d"}}/>
                            </button>
                        </Tooltip>
                      </>
                    )}
                </div>
              </li>
            );
          })
        )}
      </ul>
      
      <div className="watchlist-pagination">
        <div className="pages">
          <span className="active">1</span>
          <span>2</span>
          <span>3</span>
          <span>4</span>
          <span>5</span>
          <span>6</span>
        </div>
        <div><i className="fa-solid fa-gear"></i></div>
      </div>
    </div>
  );
};

export default WatchList;
