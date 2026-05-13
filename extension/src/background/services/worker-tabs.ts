// extension/src/background/services/worker-tabs.ts
// Manages one background "worker" tab per inbox sender, capped at MAX_WORKER_TABS
// with LRU eviction. Each worker tab navigates to /latest/inbox/all/ with a
// "#personae-claim=<sender>" fragment so the content script knows which thread
// to click + scrape. Idle worker tabs (no activity in IDLE_CLOSE_MS) are
// closed by a periodic alarm. If the user manually closes a worker tab we
// drop it from our maps and only respawn if a later inbox_list_snapshot
// mentions the same sender again.

import { log } from "../../shared/logger.js";

const MAX_WORKER_TABS = 10;
const IDLE_CLOSE_MS = 5 * 60 * 1000; // 5 min
const IDLE_CHECK_INTERVAL_MIN = 1; // 60s alarm
const BASE_URL =
  "https://business.facebook.com/latest/inbox/all/?business_id=2345105089329389&asset_id=1073328389201381";

export const THREAD_TAB_IDLE_ALARM = "personae-thread-tab-idle";

interface WorkerRecord {
  tabId: number;
  sender_name: string;
  lastActivityAt: number;
}

const bySender = new Map<string, WorkerRecord>();
const byTabId = new Map<number, WorkerRecord>();

export function isWorkerTab(tabId: number): boolean {
  return byTabId.has(tabId);
}

export function getSenderForTab(tabId: number): string | null {
  return byTabId.get(tabId)?.sender_name ?? null;
}

export function getTabIdForSender(sender_name: string): number | null {
  return bySender.get(sender_name)?.tabId ?? null;
}

export function markActivity(sender_name: string): void {
  const rec = bySender.get(sender_name);
  if (!rec) return;
  rec.lastActivityAt = Date.now();
}

function evictLruIfNeeded(): void {
  while (bySender.size >= MAX_WORKER_TABS) {
    let oldest: WorkerRecord | null = null;
    for (const rec of bySender.values()) {
      if (oldest === null || rec.lastActivityAt < oldest.lastActivityAt) oldest = rec;
    }
    if (oldest === null) return;
    log.info("worker-tabs: LRU evicting", { sender_name: oldest.sender_name, tabId: oldest.tabId });
    void chrome.tabs.remove(oldest.tabId).catch(() => {});
    bySender.delete(oldest.sender_name);
    byTabId.delete(oldest.tabId);
  }
}

function workerUrl(sender_name: string): string {
  return `${BASE_URL}#personae-claim=${encodeURIComponent(sender_name)}`;
}

async function spawnWorkerTab(sender_name: string): Promise<void> {
  evictLruIfNeeded();
  try {
    const tab = await chrome.tabs.create({ url: workerUrl(sender_name), active: false });
    if (tab.id === undefined) {
      log.warn("worker-tabs: spawn returned no tab id", { sender_name });
      return;
    }
    const rec: WorkerRecord = {
      tabId: tab.id,
      sender_name,
      lastActivityAt: Date.now(),
    };
    bySender.set(sender_name, rec);
    byTabId.set(tab.id, rec);
    log.info("worker-tabs: spawned worker tab", { sender_name, tabId: tab.id });
  } catch (err) {
    log.warn("worker-tabs: spawn failed", { sender_name, err: String(err) });
  }
}

export async function ensureWorkerTabs(senders: string[]): Promise<void> {
  for (const sender of senders) {
    if (!sender) continue;
    if (bySender.has(sender)) continue;
    await spawnWorkerTab(sender);
  }
}

export async function maybeCloseIdle(): Promise<void> {
  const now = Date.now();
  const toClose: WorkerRecord[] = [];
  for (const rec of bySender.values()) {
    if (now - rec.lastActivityAt > IDLE_CLOSE_MS) toClose.push(rec);
  }
  for (const rec of toClose) {
    log.info("worker-tabs: idle-close", {
      sender_name: rec.sender_name,
      tabId: rec.tabId,
      idleMs: now - rec.lastActivityAt,
    });
    try {
      await chrome.tabs.remove(rec.tabId);
    } catch {
      // tab may already be gone
    }
    bySender.delete(rec.sender_name);
    byTabId.delete(rec.tabId);
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  const rec = byTabId.get(tabId);
  if (!rec) return;
  log.info("worker-tabs: tab removed externally", {
    sender_name: rec.sender_name,
    tabId: rec.tabId,
  });
  byTabId.delete(tabId);
  bySender.delete(rec.sender_name);
});

export function startIdleAlarm(): void {
  void chrome.alarms.create(THREAD_TAB_IDLE_ALARM, { periodInMinutes: IDLE_CHECK_INTERVAL_MIN });
  log.info("worker-tabs: idle alarm scheduled", { periodInMinutes: IDLE_CHECK_INTERVAL_MIN });
}

export function listWorkerTabs(): Array<{ tabId: number; sender_name: string }> {
  const out: Array<{ tabId: number; sender_name: string }> = [];
  for (const rec of bySender.values()) {
    out.push({ tabId: rec.tabId, sender_name: rec.sender_name });
  }
  return out;
}

export async function closeWorkerTab(tabId: number): Promise<void> {
  try {
    await chrome.tabs.remove(tabId);
  } catch {
    // already gone — onRemoved will clean maps
  }
}
