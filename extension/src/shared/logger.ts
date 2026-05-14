// extension/src/shared/logger.ts
// Tagged logger with a runtime level gate. Reads `personae:log_level` from
// chrome.storage at module load and again on every change, so the popup can
// flip verbosity without rebuilding the extension. Default level is "info";
// flip to "warn" for a quieter session, "debug" for a deeper dive.

const TAG = "[Personae]";

type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const LEVEL_KEY = "personae:log_level";

let currentLevel: Level = "info";

function isLevel(v: unknown): v is Level {
  return v === "debug" || v === "info" || v === "warn" || v === "error";
}

// Initial read + change subscription. We guard chrome.storage access because
// the popup loads this module too and chrome.storage there is identical, but
// some non-Chrome test environments (jsdom) won't have it.
try {
  void chrome.storage?.local.get(LEVEL_KEY).then((o) => {
    const v = o[LEVEL_KEY];
    if (isLevel(v)) currentLevel = v;
  });
  chrome.storage?.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const change = changes[LEVEL_KEY];
    if (change && isLevel(change.newValue)) currentLevel = change.newValue;
  });
} catch {
  // Non-chrome context (tests) — keep the default.
}

function should(level: Level): boolean {
  return ORDER[level] >= ORDER[currentLevel];
}

export const log = {
  info: (msg: string, ctx?: unknown): void => {
    if (!should("info")) return;
    if (ctx === undefined) console.log(TAG, msg);
    else console.log(TAG, msg, ctx);
  },
  warn: (msg: string, ctx?: unknown): void => {
    if (!should("warn")) return;
    if (ctx === undefined) console.warn(TAG, msg);
    else console.warn(TAG, msg, ctx);
  },
  error: (msg: string, ctx?: unknown): void => {
    if (!should("error")) return;
    if (ctx === undefined) console.error(TAG, msg);
    else console.error(TAG, msg, ctx);
  },
};
