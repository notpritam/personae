// extension/src/background/worker-tabs.ts
// Opens a per-thread worker tab when the thread-list observer reports new
// activity, lets the content script replay bubbles to the server, then closes.

const DEDUP_TTL_MS = 60_000; // don't reopen same thread within 60s
const WORKER_LIFETIME_MS = 10_000; // close after this — observer replays bubbles synchronously on attach + 1.5s SPA settle

const recentlyProcessed = new Map<string, number>(); // thread_id → last open ts
const workerTabIds = new Set<number>();

export function isWorkerTab(tabId: number): boolean {
  return workerTabIds.has(tabId);
}

export async function spawnWorkerTab(threadUrl: string, threadId: string): Promise<void> {
  const now = Date.now();
  const last = recentlyProcessed.get(threadId);
  if (last !== undefined && now - last < DEDUP_TTL_MS) return;
  recentlyProcessed.set(threadId, now);

  // Periodically prune old entries.
  if (recentlyProcessed.size > 200) {
    for (const [k, ts] of recentlyProcessed) {
      if (now - ts > DEDUP_TTL_MS) recentlyProcessed.delete(k);
    }
  }

  try {
    const tab = await chrome.tabs.create({ url: threadUrl, active: false });
    if (typeof tab.id !== "number") return;
    const tabId = tab.id;
    workerTabIds.add(tabId);
    console.log("[personae] worker-tab: spawned", { tabId, threadId });

    // Close after WORKER_LIFETIME_MS regardless. The dom-observer replays
    // visible inbound bubbles synchronously on attach; server dedups by
    // message_id so re-spawns are idempotent.
    setTimeout(() => {
      workerTabIds.delete(tabId);
      void chrome.tabs.remove(tabId).catch((err: unknown) => {
        console.warn("[personae] worker-tab: close failed", err);
      });
    }, WORKER_LIFETIME_MS);
  } catch (err) {
    console.warn("[personae] worker-tab: spawn failed", err);
  }
}
