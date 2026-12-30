const defaultApiUrl = (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
  ? "http://localhost:3002" 
  : "https://swayam-capital.onrender.com"; // Ensure this matches your Render URL

export const API_URL = import.meta.env.VITE_API_URL || defaultApiUrl;
export const WS_URL = import.meta.env.VITE_WS_URL || API_URL;
