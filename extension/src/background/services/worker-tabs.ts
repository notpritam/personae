// extension/src/background/services/worker-tabs.ts
// Manages one background "worker" tab per inbox sender, capped at MAX_WORKER_TABS
// with LRU eviction. Each worker tab navigates to /latest/inbox/all/ with a
// "#personae-claim=<sender>" fragment so the content script knows which thread
// to click + scrape. Idle worker tabs (no activity in IDLE_CLOSE_MS) are
// closed by a periodic alarm.
//
// Resilience model:
//   • intendedSenders is the set of senders we want a live tab for. It's
//     mirrored to chrome.storage.local so it survives SW restarts.
//   • In-memory bySender/byTabId track *currently-open* tabs only.
//   • When WE initiate a close (closeWorkerTab, idle close, LRU evict) we
//     mark the tabId as deliberate AND remove the sender from
//     intendedSenders — no respawn.
//   • When Chrome fires tabs.onRemoved for a worker tab we didn't initiate,
//     the sender stays in intendedSenders and we respawn after a short
//     delay. This lets the operator close a tab manually only when they
//     also want it gone permanently (use the Mark-as-Done flow for that).
//   • On SW boot, reconcileFromStorage() scans BS tabs with claim hashes,
//     re-hydrates the in-memory maps, and respawns any intended sender
//     that doesn't have a live tab.

import { log } from "../../shared/logger.js";
import { readClaim, writeClaim } from "../../shared/claim.js";
import { URLS } from "../config.js";

const MAX_WORKER_TABS = 10;
const IDLE_CLOSE_MS = 5 * 60 * 1000; // 5 min
const IDLE_CHECK_INTERVAL_MIN = 1; // 60s alarm
const REAPER_ALARM_MIN = 1; // 60s — also catches missed onRemoved fires
const RESPAWN_DELAY_MS = 1_000;
const STORAGE_KEY_INTENDED = "personae:intended_senders";
const BASE_URL = URLS.inboxAll;

export const THREAD_TAB_IDLE_ALARM = "personae-thread-tab-idle";
export const WORKER_TAB_REAPER_ALARM = "personae-worker-tab-reaper";

interface WorkerRecord {
  tabId: number;
  sender_name: string;
  lastActivityAt: number;
  /** Set when thread-scraper has mounted the detail pane and signalled
   *  worker_ready. Used by dispatchOutboundReply to skip the brittle
   *  1.5s "give it time" sleep — we wait on this flag instead. */
  readyAt: number | null;
}

const bySender = new Map<string, WorkerRecord>();
const byTabId = new Map<number, WorkerRecord>();
const intendedSenders = new Set<string>();
const deliberatelyClosed = new Set<number>();
// Pinned senders are skipped during LRU eviction so a burst of operator
// approvals can't evict each other's in-flight worker tabs. Caller's
// responsibility to unpin in a finally — leaving a sender pinned forever
// just prevents eviction; doesn't leak anything else.
const pinnedSenders = new Set<string>();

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

export function markReady(sender_name: string): void {
  const rec = bySender.get(sender_name);
  if (!rec) return;
  rec.readyAt = Date.now();
  rec.lastActivityAt = Date.now();
  log.info("worker-tabs: marked ready", { sender_name, tabId: rec.tabId });
}

export function isWorkerReady(sender_name: string): boolean {
  return bySender.get(sender_name)?.readyAt !== null && bySender.get(sender_name)?.readyAt !== undefined;
}

export function pinSender(sender_name: string): void {
  pinnedSenders.add(sender_name);
}

export function unpinSender(sender_name: string): void {
  pinnedSenders.delete(sender_name);
}

async function persistIntended(): Promise<void> {
  try {
    await chrome.storage.local.set({ [STORAGE_KEY_INTENDED]: Array.from(intendedSenders) });
  } catch (err) {
    log.warn("worker-tabs: persistIntended failed", { err: String(err) });
  }
}

function addIntended(sender: string): void {
  if (intendedSenders.has(sender)) return;
  intendedSenders.add(sender);
  // Cap at MAX_WORKER_TABS — otherwise reconcileFromStorage on a future SW
  // boot would try to respawn more tabs than the LRU allows, and the
  // eviction picks a tab we just reattached (microseconds-older
  // lastActivityAt). Drop the oldest intent that has no live tab to keep
  // the set under cap; live-tab senders are handled by ordinary LRU.
  if (intendedSenders.size > MAX_WORKER_TABS) {
    for (const s of Array.from(intendedSenders)) {
      if (bySender.has(s) || s === sender) continue;
      intendedSenders.delete(s);
      log.info("worker-tabs: dropping oldest intent over cap", { sender: s });
      break;
    }
  }
  void persistIntended();
}

function dropIntended(sender: string): void {
  if (!intendedSenders.delete(sender)) return;
  void persistIntended();
}

function evictLruIfNeeded(): void {
  while (bySender.size >= MAX_WORKER_TABS) {
    let oldest: WorkerRecord | null = null;
    for (const rec of bySender.values()) {
      if (pinnedSenders.has(rec.sender_name)) continue;
      if (oldest === null || rec.lastActivityAt < oldest.lastActivityAt) oldest = rec;
    }
    if (oldest === null) {
      // Every record is pinned. Rather than tear down somebody's in-flight
      // send, allow the cap to be temporarily exceeded and let the next
      // unpinned activity clean up.
      log.warn("worker-tabs: at cap with all senders pinned — allowing overflow");
      return;
    }
    log.info("worker-tabs: LRU evicting", { sender_name: oldest.sender_name, tabId: oldest.tabId });
    deliberatelyClosed.add(oldest.tabId);
    dropIntended(oldest.sender_name);
    void chrome.tabs.remove(oldest.tabId).catch(() => {});
    bySender.delete(oldest.sender_name);
    byTabId.delete(oldest.tabId);
  }
}

function workerUrl(sender_name: string): string {
  return writeClaim(BASE_URL, sender_name);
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
      readyAt: null,
    };
    bySender.set(sender_name, rec);
    byTabId.set(tab.id, rec);
    addIntended(sender_name);
    log.info("worker-tabs: spawned worker tab", { sender_name, tabId: tab.id });
  } catch (err) {
    log.warn("worker-tabs: spawn failed", { sender_name, err: String(err) });
  }
}

export async function ensureWorkerTabs(senders: string[]): Promise<void> {
  for (const sender of senders) {
    if (!sender) continue;
    addIntended(sender);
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
    deliberatelyClosed.add(rec.tabId);
    dropIntended(rec.sender_name);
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
  byTabId.delete(tabId);
  bySender.delete(rec.sender_name);
  const wasDeliberate = deliberatelyClosed.delete(tabId);
  if (wasDeliberate) {
    log.info("worker-tabs: deliberate close confirmed", {
      sender_name: rec.sender_name,
      tabId: rec.tabId,
    });
    return;
  }
  // External close — operator closed the tab manually OR Chrome crashed it.
  // Stays in intendedSenders, so respawn after a brief delay (long enough
  // that an extension reload isn't fighting itself).
  log.info("worker-tabs: tab removed externally — respawning", {
    sender_name: rec.sender_name,
    tabId: rec.tabId,
    delay_ms: RESPAWN_DELAY_MS,
  });
  setTimeout(() => {
    if (!intendedSenders.has(rec.sender_name)) return; // dropped meanwhile
    if (bySender.has(rec.sender_name)) return; // already respawned (e.g. via inbox list)
    void spawnWorkerTab(rec.sender_name);
  }, RESPAWN_DELAY_MS);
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
  const rec = byTabId.get(tabId);
  if (rec) dropIntended(rec.sender_name);
  deliberatelyClosed.add(tabId);
  try {
    await chrome.tabs.remove(tabId);
  } catch {
    // already gone — onRemoved will clean maps
  }
}

/**
 * Run once at SW boot. Reads persisted intendedSenders from chrome.storage,
 * scans existing BS-inbox tabs and re-attaches by claim hash, then spawns a
 * worker for any intended sender that doesn't have a live tab.
 */
export async function reconcileFromStorage(): Promise<void> {
  try {
    const obj = await chrome.storage.local.get(STORAGE_KEY_INTENDED);
    const arr = obj[STORAGE_KEY_INTENDED];
    if (Array.isArray(arr)) {
      for (const s of arr) {
        if (typeof s === "string" && s.length > 0) intendedSenders.add(s);
      }
    }
  } catch (err) {
    log.warn("worker-tabs: reconcile — storage read failed", { err: String(err) });
  }
  if (intendedSenders.size === 0) {
    log.info("worker-tabs: reconcile — no intended senders");
    return;
  }
  // Re-attach to any matching open tab. Avoids spawning duplicates.
  // Reattached records get a slightly older lastActivityAt than the
  // current time so that if eviction ever does run during reconcile, the
  // freshly-spawned tabs (younger lastActivityAt) get evicted in
  // preference to the ones the user is presumably still working with.
  const reattachStamp = Date.now() - 1_000;
  try {
    const tabs = await chrome.tabs.query({
      url: "https://business.facebook.com/latest/inbox/all*",
    });
    for (const t of tabs) {
      if (typeof t.id !== "number" || !t.url) continue;
      const sender = readClaim(t.url);
      if (sender === null) continue;
      if (!intendedSenders.has(sender)) continue;
      if (bySender.has(sender)) continue;
      const rec: WorkerRecord = {
        tabId: t.id,
        sender_name: sender,
        lastActivityAt: reattachStamp,
        readyAt: null,
      };
      bySender.set(sender, rec);
      byTabId.set(t.id, rec);
      log.info("worker-tabs: reconcile — reattached existing tab", { sender, tabId: t.id });
    }
  } catch (err) {
    log.warn("worker-tabs: reconcile — tabs.query failed", { err: String(err) });
  }
  // Spawn any intended sender we didn't find an open tab for — but stop at
  // MAX_WORKER_TABS so we never evict what we just reattached.
  let openCount = bySender.size;
  for (const sender of intendedSenders) {
    if (bySender.has(sender)) continue;
    if (openCount >= MAX_WORKER_TABS) {
      log.info("worker-tabs: reconcile — at cap, deferring respawn", { sender });
      continue;
    }
    log.info("worker-tabs: reconcile — respawning missing intended tab", { sender });
    await spawnWorkerTab(sender);
    openCount++;
  }
}

/**
 * Belt-and-suspenders sweep on the reaper alarm: in case tabs.onRemoved
 * was missed (unusual but possible on SW restarts), verify every intended
 * sender still has a live tab; respawn any that don't.
 */
export async function runReaperPass(): Promise<void> {
  for (const sender of intendedSenders) {
    const rec = bySender.get(sender);
    if (!rec) {
      log.info("worker-tabs: reaper — missing intended tab, respawning", { sender });
      await spawnWorkerTab(sender);
      continue;
    }
    const live = await chrome.tabs.get(rec.tabId).catch(() => null);
    if (!live) {
      log.info("worker-tabs: reaper — stale tabId, cleaning + respawning", {
        sender,
        tabId: rec.tabId,
      });
      bySender.delete(sender);
      byTabId.delete(rec.tabId);
      await spawnWorkerTab(sender);
    }
  }
}

export function startReaperAlarm(): void {
  void chrome.alarms.create(WORKER_TAB_REAPER_ALARM, { periodInMinutes: REAPER_ALARM_MIN });
  log.info("worker-tabs: reaper alarm scheduled", { periodInMinutes: REAPER_ALARM_MIN });
}
