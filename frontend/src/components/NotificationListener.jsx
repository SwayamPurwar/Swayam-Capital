import { useEffect, useContext } from "react";
import { toast } from "react-toastify";
import { UserContext } from "../context/UserContextValue";
import { io } from "socket.io-client";
import { WS_URL } from "../config";

const NotificationListener = () => {
  const { user } = useContext(UserContext); // Get the logged-in user

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;
    const socket = io(WS_URL, { transports: ["websocket"], auth: { token } });
    socket.on("personal-alert", (alertData) => {
      if (user) {
        toast.info(`${alertData.title}: ${alertData.message}`, {
          position: "top-right",
          autoClose: 8000,
          theme: "dark",
        });
      }
    });

    return () => {
      socket.off("personal-alert");
      socket.disconnect();
    };
  }, [user]);

  return null; // This component doesn't render anything visible, it just listens!
};

export default NotificationListener;
