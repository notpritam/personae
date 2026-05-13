// apps/web/vite.config.ts
// Vite config — proxies /api to the Hono backend on localhost:7878 in dev.

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 19273,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://localhost:7878",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
    },
  },
});
