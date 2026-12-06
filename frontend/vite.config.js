import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The project keeps one .env at the repository root, shared with the Flask
  // backend. Vite only exposes VITE_-prefixed values to the browser, so the
  // backend secrets in that file are never bundled.
  envDir: "..",
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5000",
        changeOrigin: true,
      },
    },
  },
});
