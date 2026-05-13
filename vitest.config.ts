// vitest.config.ts
// Workspace-level vitest config; per-package configs extend this when needed.

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.tsx"],
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/.vite/**",
      // extension tests require jsdom — run via `pnpm --filter @personae/extension test`
      "extension/**",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: ["packages/**/src/**", "apps/**/src/**"],
      exclude: ["**/*.test.ts", "**/*.d.ts"],
      thresholds: { lines: 90, branches: 85 },
    },
  },
});
