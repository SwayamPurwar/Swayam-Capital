import React, { useState, useEffect, useCallback } from "react";
import axios from "axios";
import { API_URL } from "../config";
import { UserContext } from "./UserContextValue";

export { UserContext } from "./UserContextValue";

export const UserProvider = ({ children }) => {
  const [user, setUser] = useState({
    walletBalance: 0,
    avatar: "",
    email: "",
    name: ""
  });
  
  // Initialize auth state based on presence of token
  const [isAuthenticated, setIsAuthenticated] = useState(!!localStorage.getItem("token"));
  const [loading, setLoading] = useState(true);

  const updateBalance = useCallback((newBalance) => {
    setUser((prev) => ({ ...prev, walletBalance: newBalance }));
  }, []);
  const refreshProfile = useCallback(async () => {
    const token = localStorage.getItem("token");
    if (!token) return;
    const res = await axios.get(`${API_URL}/user/profile`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    setUser(res.data);
    localStorage.setItem("walletBalance", res.data.walletBalance);
    if (res.data.avatar) localStorage.setItem("avatar", res.data.avatar);
    return res.data;
  }, []);

  const login = (token, balance) => {
    localStorage.setItem("token", token);
    localStorage.setItem("walletBalance", balance);
    setIsAuthenticated(true);
  };

  const logout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("walletBalance");
    localStorage.removeItem("avatar");
    setIsAuthenticated(false);
    setUser({ walletBalance: 0, avatar: "", email: "", name: "" });
  };

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        // If no token exists, stop loading and return (Guest state)
        if (!localStorage.getItem("token")) {
          setLoading(false);
          return;
        }
        await refreshProfile();
      } catch {
        console.error("Failed to load user profile");
        // FIX: Log out if token is invalid or server error occurs
        logout();
      } finally {
        setLoading(false);
      }
    };

    fetchProfile();
  }, [isAuthenticated, refreshProfile]);

  return (
    <UserContext.Provider value={{ user, setUser, updateBalance, refreshProfile, isAuthenticated, login, logout, loading }}>
      {children}
    </UserContext.Provider>
  );
};
