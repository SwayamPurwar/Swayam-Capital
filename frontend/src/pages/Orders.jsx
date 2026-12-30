import React, { useState, useEffect, useCallback, useContext } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { io } from "socket.io-client"; 
import { API_URL, WS_URL } from "../config";
import { toast } from "react-toastify";
import { UserContext } from "../context/UserContextValue";
import "./Holdings.css"; // Reuse the dark theme layout classes

const Orders = () => {
  const [orders, setOrders] = useState([]);
  const [activeTab, setActiveTab] = useState("Regular");
  const [cancelingOrderId, setCancelingOrderId] = useState(null);
  const { refreshProfile } = useContext(UserContext);

  const fetchOrders = useCallback(async () => {
    const token = localStorage.getItem("token");
    const res = await axios.get(`${API_URL}/allOrders`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    setOrders(res.data.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
  }, []);

  useEffect(() => {
    fetchOrders().catch((err) => console.error("Error fetching orders:", err));
    
    // Connect to socket to listen for real-time order execution updates
    const socket = io(WS_URL, {
      auth: { token: localStorage.getItem("token") }
    });
    socket.on("order-updated", (updatedOrder) => {
      refreshProfile().catch((err) => console.error("Error refreshing account:", err));
      setOrders((prevOrders) => {
        const exists = prevOrders.some((order) => order._id === updatedOrder._id);
        return exists
          ? prevOrders.map((order) => order._id === updatedOrder._id ? updatedOrder : order)
          : [updatedOrder, ...prevOrders];
      });
    });

    return () => socket.disconnect();
  }, [fetchOrders, refreshProfile]);

  const handleCancelOrder = async (orderId) => {
    setCancelingOrderId(orderId);
    try {
      const token = localStorage.getItem("token");
      const res = await axios.put(`${API_URL}/cancelOrder/${orderId}`, {}, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.data.newBalance !== undefined) updateBalance(res.data.newBalance);
      setOrders((current) => current.map((order) =>
        order._id === orderId ? { ...order, status: "Cancelled" } : order
      ));
      toast.success("Order cancelled");
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not cancel order");
      fetchOrders().catch((fetchErr) => console.error("Error refreshing orders:", fetchErr));
    } finally {
      setCancelingOrderId(null);
    }
  };

  // Logic to filter orders based on the active tab
  const filteredOrders = orders.filter(order => {
    if (activeTab === "Regular") return order.orderType === "LIMIT" || !order.orderType;
    if (activeTab === "GTT") return order.orderType === "GTT";
    return true; 
  });

  return (
    <div className="holdings-container">
      
      <div className="holdings-header">
        <h3 style={{ fontSize: "1.2rem", fontWeight: "400", color: "#cecece", margin: 0 }}>
           Orders ({filteredOrders.length})
        </h3>
        <div className="tabs" style={{ margin: "0 auto", paddingRight: "100px" }}>
          {["Regular", "GTT"].map(tab => (
            <span 
              key={tab}
              className={activeTab === tab ? "active" : ""} 
              onClick={() => setActiveTab(tab)}
              style={{ cursor: "pointer" }}
            >
              {tab}
            </span>
          ))}
        </div>
        <div style={{ display: "flex", gap: "15px", fontSize: "12px", color: "#4184f3", cursor: "pointer" }}>
          <span><i className="fa-solid fa-magnifying-glass"></i> Search</span>
          <span><i className="fa-solid fa-download"></i> Download</span>
        </div>
      </div>

      {/* Orders Content */}
      {filteredOrders.length === 0 ? (
        <div style={{ textAlign: "center", padding: "120px 0", color: "#888" }}>
          <i className="fa-regular fa-clock" style={{ fontSize: "3.5rem", color: "#2b2b2b", marginBottom: "20px" }}></i>
          <p style={{ fontSize: "1.1rem" }}>You haven't placed any {activeTab} orders today</p>
          <Link to="/" style={{ color: "#4184f3", textDecoration: "none", display: "inline-block", marginTop: "15px" }}>
             Go to Watchlist to start trading
          </Link>
        </div>
      ) : (
        <div className="order-table">
          <table>
            <thead>
              <tr>
                <th style={{ textAlign: "left" }}>Time</th>
                <th style={{ textAlign: "left" }}>Type</th>
                <th style={{ textAlign: "left" }}>Instrument</th>
                <th style={{ textAlign: "left" }}>Product</th>
                <th>Qty.</th>
                <th>Avg. price</th>
                {activeTab === "GTT" && <th>Trigger</th>}
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((order, index) => {
                const isBuy = order.mode === "BUY";
                const statusLabel = {
                  Pending: "OPEN",
                  Processing: "PROCESSING",
                  Executed: "COMPLETE",
                  Cancelled: "CANCELLED",
                  Rejected: "REJECTED",
                }[order.status] || order.status;
                const statusColor = order.status === "Pending" || order.status === "Processing"
                  ? "#ff9800"
                  : order.status === "Executed" ? "#4caf50" : "#df514d";
                const timeStr = order.createdAt 
                  ? new Date(order.createdAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit', second:'2-digit'})
                  : "--:--:--"; 

                return (
                  <tr key={index}>
                    {/* Time */}
                    <td style={{ color: "#888", textAlign: "left", fontSize: "12px" }}>{timeStr}</td>
                    
                    {/* Type Badge (Buy/Sell) */}
                    <td style={{ textAlign: "left" }}>
                      <span className={isBuy ? "buy" : "sell"} style={{ padding: "3px 6px", borderRadius: "2px", fontSize: "10px", fontWeight: "600" }}>
                        {order.mode}
                      </span>
                    </td>

                    {/* Instrument Name */}
                    <td style={{ textAlign: "left", color: "#cecece", fontWeight: "500" }}>{order.name}</td>
                    
                    {/* Product Type (CNC) */}
                    <td style={{ textAlign: "left" }}>
                       <span style={{ backgroundColor: "rgba(255, 87, 34, 0.1)", color: "#ff5722", padding: "3px 6px", borderRadius: "2px", fontSize: "10px", fontWeight: "600" }}>
                          CNC
                       </span>
                    </td>

                    {/* Quantity (Completed / Total) */}
                    <td>{order.qty} / {order.qty}</td>

                    {/* Price */}
                    <td>{order.price.toFixed(2)}</td>

                    {/* Trigger Price for GTT orders */}
                    {activeTab === "GTT" && <td>{order.triggerPrice?.toFixed(2) || "0.00"}</td>}

                    {/* Status Badge */}
                    <td>
                      <span style={{
                        padding: "4px 8px",
                        borderRadius: "2px",
                        fontSize: "10px",
                        fontWeight: "600",
                        backgroundColor: `${statusColor}1a`,
                        color: statusColor,
                        border: `1px solid ${statusColor}33`,
                        textTransform: "uppercase"
                      }}>
                        {statusLabel}
                      </span>
                    </td>
                    <td>
                      {order.status === "Pending" && (
                        <button
                          type="button"
                          onClick={() => handleCancelOrder(order._id)}
                          disabled={cancelingOrderId === order._id}
                          style={{ color: "#df514d", background: "transparent", border: "1px solid #df514d", borderRadius: "3px", padding: "4px 8px", cursor: "pointer" }}
                        >
                          {cancelingOrderId === order._id ? "Cancelling…" : "Cancel"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default Orders;
