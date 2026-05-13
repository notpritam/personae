// extension/src/content/auto-crawler.ts
// Active thread crawler. Periodically clicks each unread thread to let the
// DOM observer fire. Runs regardless of tab visibility — pause is manual via
// the floating control widget.

const PASS_INTERVAL_MS = 30_000; // full sweep every 30s
const PER_THREAD_DWELL_MS = 1500; // time per thread to let messages render
const MAX_THREADS_PER_PASS = 8;
const INITIAL_DELAY_MS = 5000;
const ENABLED_STORAGE_KEY = "personae.crawler_enabled";

export interface CrawlerControl {
  stop: () => void;
  setEnabled: (on: boolean) => void;
  isEnabled: () => boolean;
  onPassStart: (callback: (() => void) | null) => void;
}

export function startCrawler(): CrawlerControl {
  let stopped = false;
  let enabled = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let passStartListener: (() => void) | null = null;

  // Hydrate initial enabled flag from storage (default true).
  void (async (): Promise<void> => {
    try {
      const got = await chrome.storage.local.get(ENABLED_STORAGE_KEY);
      const stored = got[ENABLED_STORAGE_KEY];
      if (typeof stored === "boolean") enabled = stored;
    } catch (e) {
      console.warn("[personae] crawler: failed to read enabled flag", e);
    }
  })();

  const tick = async (): Promise<void> => {
    if (stopped) return;
    if (!enabled) {
      timer = setTimeout(() => void tick(), PASS_INTERVAL_MS);
      return;
    }
    try {
      if (passStartListener) {
        try {
          passStartListener();
        } catch (e) {
          console.warn("[personae] crawler: passStartListener threw", e);
        }
      }
      await runPass(() => stopped || !enabled);
    } catch (e) {
      console.warn("[personae] crawler pass failed", e);
    }
    if (!stopped) timer = setTimeout(() => void tick(), PASS_INTERVAL_MS);
  };

  // Start after a short delay so the page settles.
  timer = setTimeout(() => void tick(), INITIAL_DELAY_MS);

  return {
    stop: (): void => {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
    setEnabled: (on: boolean): void => {
      enabled = on;
      void (async (): Promise<void> => {
        try {
          await chrome.storage.local.set({ [ENABLED_STORAGE_KEY]: on });
        } catch (e) {
          console.warn("[personae] crawler: failed to persist enabled flag", e);
        }
      })();
    },
    isEnabled: (): boolean => enabled,
    onPassStart: (callback: (() => void) | null): void => {
      passStartListener = callback;
    },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findThreadRows(): HTMLElement[] {
  // Try the most-specific selector first, then broaden.
  const selectors = [
    '[data-surface*="thread_list/thread_row"]',
    '[data-pagelet="GenericThreadListView"] [role="link"]',
    '[role="navigation"] [role="link"]',
  ];
  for (const sel of selectors) {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(sel));
    if (nodes.length > 0) return nodes;
  }
  return [];
}

function resolveClickTarget(row: HTMLElement): HTMLElement {
  // Prefer an <a> ancestor or descendant; fall back to the row itself.
  const anchorAncestor = row.closest("a");
  if (anchorAncestor instanceof HTMLElement) return anchorAncestor;
  const anchorDescendant = row.querySelector("a");
  if (anchorDescendant instanceof HTMLElement) return anchorDescendant;
  const linkRole = row.querySelector('[role="link"]');
  if (linkRole instanceof HTMLElement) return linkRole;
  return row;
}

async function runPass(shouldAbort: () => boolean): Promise<void> {
  const rows = findThreadRows();
  if (rows.length === 0) {
    return;
  }
  // Dedupe by click target so nested data-surface spans don't trigger twice.
  const seen = new Set<HTMLElement>();
  const targets: HTMLElement[] = [];
  for (const row of rows) {
    const t = resolveClickTarget(row);
    if (seen.has(t)) continue;
    seen.add(t);
    targets.push(t);
    if (targets.length >= MAX_THREADS_PER_PASS) break;
  }

  for (const target of targets) {
    if (shouldAbort()) return;
    try {
      target.click();
    } catch (e) {
      console.warn("[personae] crawler click failed", e);
      continue;
    }
    await sleep(PER_THREAD_DWELL_MS);
  }
}
