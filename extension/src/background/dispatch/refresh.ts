// extension/src/background/dispatch/refresh.ts
// Handles `refresh_request` from the server: routes to monitor / worker /
// comments-monitor tabs by scope. Doesn't touch the WS client — every send
// here goes to a content script via chrome.tabs.sendMessage.

import { log } from "../../shared/logger.js";
import { ensureWorkerTabs, getTabIdForSender, listWorkerTabs } from "../services/worker-tabs.js";
import type { RefreshRequestMsg } from "@personae/extension-bridge";

const INBOX_ALL_URL_PATTERN = "https://business.facebook.com/latest/inbox/all*";
const COMMENTS_INBOX_URL_PATTERN = "https://business.facebook.com/latest/inbox/instagram*";

// Locate the inbox-all monitor tab — i.e. a tab on /latest/inbox/all that
// is NOT one of our worker tabs.
export async function findMonitorTabId(): Promise<number | null> {
  const tabs = await chrome.tabs.query({ url: INBOX_ALL_URL_PATTERN });
  const workerTabIds = new Set(listWorkerTabs().map((w) => w.tabId));
  for (const t of tabs) {
    if (typeof t.id === "number" && !workerTabIds.has(t.id)) return t.id;
  }
  return null;
}

// Locate the IG comments-monitor tab. /inbox/instagram is the comments
// channel; /inbox/instagram_direct is DMs — skip those.
export async function findCommentsMonitorTabId(): Promise<number | null> {
  try {
    const tabs = await chrome.tabs.query({ url: COMMENTS_INBOX_URL_PATTERN });
    for (const t of tabs) {
      if (typeof t.id !== "number" || !t.url) continue;
      try {
        const path = new URL(t.url).pathname;
        if (path.startsWith("/latest/inbox/instagram_direct")) continue;
        return t.id;
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function sendRefreshTo(
  tabId: number,
  kind: "refresh_now" | "deep_rescrape",
  extra?: Record<string, unknown>,
): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, { kind, ...extra });
    log.info("refresh: sent to tab", { tabId, kind });
  } catch (err) {
    log.warn("refresh: sendMessage failed", { tabId, kind, err: String(err) });
  }
}

async function waitForWorkerTab(sender: string, timeoutMs = 15_000): Promise<number | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const tabId = getTabIdForSender(sender);
    if (tabId !== null) return tabId;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

export async function dispatchRefresh(msg: RefreshRequestMsg): Promise<void> {
  if (msg.scope === "all") {
    const monitorTabId = await findMonitorTabId();
    if (monitorTabId !== null) await sendRefreshTo(monitorTabId, "refresh_now");
    for (const w of listWorkerTabs()) await sendRefreshTo(w.tabId, "refresh_now");
    return;
  }
  if (msg.scope === "thread") {
    if (msg.thread_key === undefined) {
      log.warn("refresh: scope=thread without thread_key");
      return;
    }
    const tabId = getTabIdForSender(msg.thread_key);
    if (tabId !== null) await sendRefreshTo(tabId, "refresh_now");
    else log.warn("refresh: no worker tab", { thread_key: msg.thread_key });
    return;
  }
  if (msg.scope === "deep_thread") {
    if (msg.thread_key === undefined) {
      log.warn("refresh: scope=deep_thread without thread_key");
      return;
    }
    const sender = msg.thread_key;
    let tabId = getTabIdForSender(sender);
    if (tabId === null) {
      // Worker tab may have been LRU-evicted (or never opened). Spawn one and
      // give it time to claim + land on the right thread before kicking off
      // the deep rescrape — otherwise the validator would land on whatever
      // thread BS happened to last show and validate the wrong person.
      log.info("refresh: deep_rescrape spawning worker tab", { sender });
      await ensureWorkerTabs([sender]);
      tabId = await waitForWorkerTab(sender);
      if (tabId === null) {
        log.warn("refresh: deep_rescrape — worker tab never registered", { sender });
        return;
      }
      // Extra grace so thread-scraper has time to click the row + mount detail.
      await new Promise((r) => setTimeout(r, 2_500));
    }
    await sendRefreshTo(tabId, "deep_rescrape", { expected_sender: sender });
    return;
  }
  if (msg.scope === "comments_inbox") {
    const tabId = await findCommentsMonitorTabId();
    if (tabId === null) {
      log.warn("refresh: no comments-monitor tab for comments_inbox");
      return;
    }
    try {
      await chrome.tabs.sendMessage(tabId, { kind: "refresh_comments_inbox" });
      log.info("refresh: dispatched refresh_comments_inbox", { tabId });
    } catch (err) {
      log.warn("refresh: refresh_comments_inbox dispatch failed", { err: String(err) });
    }
    return;
  }
  if (msg.scope === "post" || msg.scope === "deep_post") {
    if (msg.thread_key === undefined) {
      log.warn("refresh: scope=post without thread_key");
      return;
    }
    const tabId = await findCommentsMonitorTabId();
    if (tabId === null) {
      log.warn("refresh: no comments-monitor tab for post", { meta_post_id: msg.thread_key });
      return;
    }
    try {
      await chrome.tabs.sendMessage(tabId, {
        kind: "refresh_post",
        meta_post_id: msg.thread_key,
        deep: msg.scope === "deep_post",
      });
      log.info("refresh: dispatched refresh_post", { tabId, meta_post_id: msg.thread_key });
    } catch (err) {
      log.warn("refresh: refresh_post dispatch failed", { err: String(err) });
    }
  }
}
