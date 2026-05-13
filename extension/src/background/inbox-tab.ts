// extension/src/background/inbox-tab.ts
// Ensures a pinned, background Business Suite inbox tab is always available
// while the extension is paired. Reopens if closed.

import { isWorkerTab } from "./worker-tabs.js";
import { log } from "../shared/logger.js";

const INBOX_URL = "https://business.facebook.com/latest/inbox/instagram_direct";
const URL_PATTERN = "https://business.facebook.com/latest/inbox/*";
const INBOX_PATH_PREFIX = "/latest/inbox/instagram_direct";
const REOPEN_DEBOUNCE_MS = 5000;

let trackedTabId: number | null = null;
let reopenTimer: ReturnType<typeof setTimeout> | null = null;
let supervisorActive = false;
let listenersInstalled = false;

export async function ensureInboxTab(): Promise<number | null> {
  try {
    const existing = await chrome.tabs.query({ url: URL_PATTERN });
    const first: chrome.tabs.Tab | undefined = existing[0];
    if (first && typeof first.id === "number") {
      trackedTabId = first.id;
      log.info("inbox-tab: tracking existing tab", { tabId: trackedTabId, url: first.url });
      return trackedTabId;
    }
    const created = await chrome.tabs.create({
      url: INBOX_URL,
      pinned: true,
      active: false,
    });
    trackedTabId = typeof created.id === "number" ? created.id : null;
    log.info("inbox-tab: created tab", { tabId: trackedTabId, url: INBOX_URL });
    return trackedTabId;
  } catch (err) {
    log.warn("inbox-tab: ensure failed", err);
    return null;
  }
}

function scheduleReopen(): void {
  if (!supervisorActive) return;
  if (reopenTimer) {
    clearTimeout(reopenTimer);
    reopenTimer = null;
  }
  log.info("inbox-tab: reopen scheduled in 5s");
  reopenTimer = setTimeout(() => {
    reopenTimer = null;
    void ensureInboxTab();
  }, REOPEN_DEBOUNCE_MS);
}

function handleRemoved(tabId: number): void {
  if (tabId !== trackedTabId) return;
  log.info("inbox-tab: tracked tab closed, scheduling reopen", { tabId });
  trackedTabId = null;
  scheduleReopen();
}

function handleStartup(): void {
  void ensureInboxTab();
}

function handleUpdated(tabId: number, changeInfo: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab): void {
  if (!supervisorActive) return;
  if (tabId !== trackedTabId) return;
  if (isWorkerTab(tabId)) return;
  if (typeof changeInfo.url !== "string") return;
  let url: URL;
  try {
    url = new URL(changeInfo.url);
  } catch {
    return;
  }
  // If the tracked tab drifts away from instagram_direct (e.g. the crawler or
  // a stray click navigated to /latest/inbox/all or off Business Suite),
  // bounce it back to the canonical inbox URL.
  const drifted =
    !url.hostname.endsWith("business.facebook.com") || !url.pathname.startsWith(INBOX_PATH_PREFIX);
  if (!drifted) return;
  log.info("inbox-tab: drift detected, bouncing back", { tabId, url: changeInfo.url });
  void chrome.tabs.update(tabId, { url: INBOX_URL }).catch((e: unknown) => {
    log.warn("inbox-tab: bounce failed", e);
  });
  // Reference tab so eslint doesn't complain about unused params.
  void tab;
}

export function startInboxTabSupervisor(): void {
  supervisorActive = true;
  if (!listenersInstalled) {
    chrome.tabs.onRemoved.addListener(handleRemoved);
    chrome.tabs.onUpdated.addListener(handleUpdated);
    chrome.runtime.onStartup.addListener(handleStartup);
    chrome.runtime.onInstalled.addListener(handleStartup);
    listenersInstalled = true;
    log.info("inbox-tab: supervisor listeners installed");
  }
  void ensureInboxTab();
}

export function stopInboxTabSupervisor(): void {
  supervisorActive = false;
  if (reopenTimer) {
    clearTimeout(reopenTimer);
    reopenTimer = null;
  }
}

export function getTrackedTabId(): number | null {
  return trackedTabId;
}
