import React, { useState, useEffect, useCallback } from "react";
import axios from "axios";
import { API_URL } from "../config";
import { UserContext } from "./UserContextValue";

export { UserContext } from "./UserContextValue";

const getInitialUser = () => {
  const defaults = { walletBalance: Number(localStorage.getItem("walletBalance")) || 0, avatar: localStorage.getItem("avatar") || "", email: "", name: "" };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem("userProfile") || "{}") };
  } catch {
    return defaults;
  }
};

export const UserProvider = ({ children }) => {
  const [user, setUser] = useState(getInitialUser);
  
  // Initialize auth state based on presence of token
  const [isAuthenticated, setIsAuthenticated] = useState(!!localStorage.getItem("token"));
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState(false);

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
    setProfileError(false);
    localStorage.setItem("userProfile", JSON.stringify(res.data));
    localStorage.setItem("walletBalance", res.data.walletBalance);
    if (res.data.avatar) localStorage.setItem("avatar", res.data.avatar);
    return res.data;
  }, []);

  const login = (token, balance) => {
    localStorage.setItem("token", token);
    localStorage.setItem("walletBalance", balance);
    setUser((prev) => ({ ...prev, walletBalance: balance }));
    setProfileError(false);
    setLoading(true);
    setIsAuthenticated(true);
  };

  const logout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("walletBalance");
    localStorage.removeItem("avatar");
    localStorage.removeItem("userProfile");
    setIsAuthenticated(false);
    setProfileError(false);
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
      } catch (error) {
        const status = error.response?.status;
        console.error("Failed to load user profile");
        if ([401, 403, 404].includes(status)) logout();
        else setProfileError(true);
      } finally {
        setLoading(false);
      }
    };

    fetchProfile();
  }, [isAuthenticated, refreshProfile]);

  return (
    <UserContext.Provider value={{ user, setUser, updateBalance, refreshProfile, profileError, isAuthenticated, login, logout, loading }}>
      {children}
    </UserContext.Provider>
  );
};
