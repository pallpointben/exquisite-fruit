import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Set when the app is served under a path, e.g. BASE_PATH=/exquisite-fruit.
  base: `${(process.env.BASE_PATH ?? "").replace(/\/+$/, "")}/`,
  build: {
    rollupOptions: {
      input: { main: "index.html", admin: "admin.html" },
    },
  },
  server: {
    proxy: {
      "/api": { target: "http://localhost:8787", ws: true },
    },
  },
});
