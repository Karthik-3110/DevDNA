import { AuthProvider } from "./components/Auth";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "./App";
import "./index.css";

const origin = import.meta.env.VITE_API_BASE_URL?.split(",")[0];
if (origin && !["localhost", "127.0.0.1"].includes(location.hostname)) {
  const link = document.createElement("link");
  link.rel = "preconnect";
  link.href = origin;
  document.head.append(link);
}
createRoot(document.getElementById("root")).render(
  <HashRouter>
    <AuthProvider>
      <App />
    </AuthProvider>
  </HashRouter>,
);
