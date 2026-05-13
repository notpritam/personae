// extension/src/background/worker-tabs.ts
// One persistent worker tab per thread. spawnWorkerTab reuses the existing
// tab for a given thread_id; the dom-observer inside that tab streams new
// bubbles to the server in real time, so no auto-close is needed.
// LRU cap keeps the total worker tab count bounded.

import { log } from "../shared/logger.js";

const MAX_WORKER_TABS = 6; // LRU cap — oldest closed when exceeded
const REUSE_REFRESH_COOLDOWN_MS = 30_000; // don't reload existing worker tab more often than this

const tabByThreadId = new Map<string, number>(); // thread_id → tab.id
const threadByTabId = new Map<number, string>(); // tab.id → thread_id (reverse for fast onRemoved cleanup)
const lastRefreshByThreadId = new Map<string, number>();
const lruOrder: string[] = []; // most-recent thread_id at the end

let listenersInstalled = false;

export function isWorkerTab(tabId: number): boolean {
  return threadByTabId.has(tabId);
}

function ensureListeners(): void {
  if (listenersInstalled) return;
  chrome.tabs.onRemoved.addListener((tabId) => {
    const threadId = threadByTabId.get(tabId);
    if (threadId === undefined) return;
    log.info("worker-tab: removed", { tabId, threadId });
    threadByTabId.delete(tabId);
    tabByThreadId.delete(threadId);
    lastRefreshByThreadId.delete(threadId);
    const idx = lruOrder.indexOf(threadId);
    if (idx !== -1) lruOrder.splice(idx, 1);
  });
  listenersInstalled = true;
  log.info("worker-tabs: listeners installed");
}

function bumpLru(threadId: string): void {
  const idx = lruOrder.indexOf(threadId);
  if (idx !== -1) lruOrder.splice(idx, 1);
  lruOrder.push(threadId);
}

async function evictIfOverCap(): Promise<void> {
  while (lruOrder.length > MAX_WORKER_TABS) {
    const oldest = lruOrder.shift();
    if (oldest === undefined) break;
    const tabId = tabByThreadId.get(oldest);
    if (tabId === undefined) continue;
    log.info("worker-tab: evict (LRU)", { tabId, threadId: oldest });
    tabByThreadId.delete(oldest);
    threadByTabId.delete(tabId);
    lastRefreshByThreadId.delete(oldest);
    try {
      await chrome.tabs.remove(tabId);
    } catch (err) {
      log.warn("worker-tab: evict close failed", { tabId, err: String(err) });
    }
  }
}

export async function spawnWorkerTab(threadUrl: string, threadId: string): Promise<void> {
  ensureListeners();

  const existingTabId = tabByThreadId.get(threadId);
  if (existingTabId !== undefined) {
    // Verify the tab still exists and is alive; clean up if not.
    try {
      await chrome.tabs.get(existingTabId);
      bumpLru(threadId);
      const now = Date.now();
      const lastRefresh = lastRefreshByThreadId.get(threadId) ?? 0;
      if (now - lastRefresh < REUSE_REFRESH_COOLDOWN_MS) {
        log.info("worker-tab: reuse (no refresh — cooldown)", { tabId: existingTabId, threadId });
        return;
      }
      lastRefreshByThreadId.set(threadId, now);
      log.info("worker-tab: reuse + reload", { tabId: existingTabId, threadId });
      await chrome.tabs.reload(existingTabId);
      return;
    } catch {
      log.info("worker-tab: stale entry — recreating", { threadId });
      tabByThreadId.delete(threadId);
      threadByTabId.delete(existingTabId);
      lastRefreshByThreadId.delete(threadId);
      const idx = lruOrder.indexOf(threadId);
      if (idx !== -1) lruOrder.splice(idx, 1);
    }
  }

  try {
    const tab = await chrome.tabs.create({ url: threadUrl, active: false });
    if (typeof tab.id !== "number") {
      log.warn("worker-tab: create returned no tab id");
      return;
    }
    tabByThreadId.set(threadId, tab.id);
    threadByTabId.set(tab.id, threadId);
    lastRefreshByThreadId.set(threadId, Date.now());
    bumpLru(threadId);
    log.info("worker-tab: spawn", { tabId: tab.id, threadId, threadUrl });
    await evictIfOverCap();
  } catch (err) {
    log.warn("worker-tab: spawn failed", { err: String(err) });
  }
}
