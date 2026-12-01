import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("react-dom") || id.includes("react-router") || id.includes("/react/")) {
            return "react-vendor";
          }
          if (id.includes("recharts")) {
            return "charts-vendor";
          }
          if (id.includes("@xyflow")) {
            return "flow-vendor";
          }
          if (id.includes("jspdf") || id.includes("html2canvas") || id.includes("dompurify")) {
            return "pdf-vendor";
          }
          if (id.includes("react-syntax-highlighter") || id.includes("prismjs") || id.includes("refractor")) {
            return "syntax-vendor";
          }
          if (id.includes("lucide-react")) {
            return "icons-vendor";
          }
          return undefined;
        },
      },
    },
  },
});
