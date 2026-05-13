// extension/src/content/auto-crawler.ts
// Active thread crawler. While the page is hidden (user is on another tab),
// periodically clicks each unread thread to let the DOM observer fire.

const PASS_INTERVAL_MS = 30_000; // full sweep every 30s
const PER_THREAD_DWELL_MS = 1500; // time per thread to let messages render
const MAX_THREADS_PER_PASS = 8;
const INITIAL_DELAY_MS = 5000;

let stopped = false;

export function startCrawler(): () => void {
  stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const tick = async (): Promise<void> => {
    if (stopped) return;
    if (document.visibilityState === "visible") {
      // User is looking at the tab — don't auto-click, just reschedule.
      timer = setTimeout(() => void tick(), PASS_INTERVAL_MS);
      return;
    }
    try {
      await runPass();
    } catch (e) {
      console.warn("[personae] crawler pass failed", e);
    }
    if (!stopped) timer = setTimeout(() => void tick(), PASS_INTERVAL_MS);
  };

  // Start after a short delay so the page settles.
  timer = setTimeout(() => void tick(), INITIAL_DELAY_MS);

  return (): void => {
    stopped = true;
    if (timer) clearTimeout(timer);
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

async function runPass(): Promise<void> {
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
    if (stopped) return;
    if (document.visibilityState === "visible") return;
    try {
      target.click();
    } catch (e) {
      console.warn("[personae] crawler click failed", e);
      continue;
    }
    await sleep(PER_THREAD_DWELL_MS);
  }
}
