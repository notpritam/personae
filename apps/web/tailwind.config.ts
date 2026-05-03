// apps/web/tailwind.config.ts
// Tailwind v3 configuration scanning Vite-served React files.

import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: { extend: {} },
  plugins: [],
} satisfies Config;
