// extension/vite.config.ts
// Vite + @crxjs build for the MV3 extension. Manifest is the source of truth.
// Note: @personae/extension-bridge is aliased to its messages-only entry so that
// node:crypto (used in auth.ts + secret.ts) is never bundled for the browser.

import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "url";
import { resolve, dirname } from "path";
import { defineConfig } from "vite";
import manifest from "./manifest.json" with { type: "json" };

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), crx({ manifest })],
  resolve: {
    alias: {
      // Expose only the browser-safe messages module; auth + secret use node:crypto.
      "@personae/extension-bridge": resolve(__dirname, "../packages/extension-bridge/src/messages.ts"),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    exclude: ["dist-types/**", "node_modules/**"],
  },
});
