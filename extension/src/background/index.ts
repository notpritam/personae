// extension/src/background/index.ts
// Thin SW orchestrator. Boots the WS client, then on the connect transition
// delegates to:
//   • services/tab-supervisor   — opens BS home + inbox tabs once
//   • services/worker-tabs      — per-sender worker tab lifecycle + idle close
//   • services/tab-validator    — verifies each worker tab is on the right thread
// Runtime onMessage handlers (popup get_state / rebind_secret, scrapers
// pushing snapshots and pings, content scripts asking claim_sender) live
// here purely as dispatchers — they delegate to the services.

import { WsClient } from "./ws-client.js";
import {
  ensureMainTabs,
  getReloadIntervalMinutes,
  maybeReloadMainTabs,
  openBusinessSuiteTabs,
  reloadMainTabsNow,
  setReloadIntervalMinutes,
  startTabSupervisor,
  TAB_ENSURE_ALARM,
  TAB_RELOAD_ALARM,
} from "./services/tab-supervisor.js";
import {
  ensureWorkerTabs,
  getSenderForTab,
  getTabIdForSender,
  isWorkerTab,
  markActivity,
  maybeCloseIdle,
  startIdleAlarm,
  startReaperAlarm,
  reconcileFromStorage,
  runReaperPass,
  THREAD_TAB_IDLE_ALARM,
  WORKER_TAB_REAPER_ALARM,
  listWorkerTabs,
  closeWorkerTab,
} from "./services/worker-tabs.js";
import { startTabValidator, TAB_VALIDATOR_ALARM, runValidationPass } from "./services/tab-validator.js";
import { getSecret } from "../shared/storage.js";
import { log } from "../shared/logger.js";
import type { ConnState } from "./ws-client.js";
import type {
  HomeSnapshotMsg,
  InboxListSnapshotMsg,
  InstagramPostDetailSnapshotMsg,
  InstagramPostsSnapshotMsg,
  OutboundCommentReplyMsg,
  OutboundReplyMsg,
  RefreshRequestMsg,
  SendResultMsg,
  ThreadMessagesMsg,
} from "@personae/extension-bridge";

const INBOX_ALL_URL_PATTERN = "https://business.facebook.com/latest/inbox/all*";

async function findMonitorTabId(): Promise<number | null> {
  const tabs = await chrome.tabs.query({ url: INBOX_ALL_URL_PATTERN });
  const workerTabIds = new Set(listWorkerTabs().map((w) => w.tabId));
  for (const t of tabs) {
    if (typeof t.id === "number" && !workerTabIds.has(t.id)) return t.id;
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
    log.info("background: sent refresh to tab", { tabId, kind });
  } catch (err) {
    log.warn("background: refresh sendMessage failed", { tabId, kind, err: String(err) });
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

async function dispatchRefresh(msg: RefreshRequestMsg): Promise<void> {
  if (msg.scope === "all") {
    const monitorTabId = await findMonitorTabId();
    if (monitorTabId !== null) await sendRefreshTo(monitorTabId, "refresh_now");
    for (const w of listWorkerTabs()) await sendRefreshTo(w.tabId, "refresh_now");
    return;
  }
  if (msg.scope === "thread") {
    if (msg.thread_key === undefined) {
      log.warn("background: refresh_request scope=thread without thread_key");
      return;
    }
    const tabId = getTabIdForSender(msg.thread_key);
    if (tabId !== null) await sendRefreshTo(tabId, "refresh_now");
    else log.warn("background: no worker tab for refresh_request", { thread_key: msg.thread_key });
    return;
  }
  if (msg.scope === "deep_thread") {
    if (msg.thread_key === undefined) {
      log.warn("background: refresh_request scope=deep_thread without thread_key");
      return;
    }
    const sender = msg.thread_key;
    let tabId = getTabIdForSender(sender);
    if (tabId === null) {
      // Worker tab may have been LRU-evicted (or never opened). Spawn one and
      // give it time to claim + land on the right thread before kicking off
      // the deep rescrape — otherwise the validator would land on whatever
      // thread BS happened to last show and validate the wrong person.
      log.info("background: deep_rescrape spawning worker tab", { sender });
      await ensureWorkerTabs([sender]);
      tabId = await waitForWorkerTab(sender);
      if (tabId === null) {
        log.warn("background: deep_rescrape — worker tab never registered", { sender });
        return;
      }
      // Extra grace so thread-scraper has time to click the row + mount detail
      await new Promise((r) => setTimeout(r, 2_500));
    }
    await sendRefreshTo(tabId, "deep_rescrape", { expected_sender: sender });
    return;
  }
  if (msg.scope === "comments_inbox") {
    const tabId = await findCommentsMonitorTabId();
    if (tabId === null) {
      log.warn("background: no comments-monitor tab for comments_inbox refresh");
      return;
    }
    try {
      await chrome.tabs.sendMessage(tabId, { kind: "refresh_comments_inbox" });
      log.info("background: dispatched refresh_comments_inbox", { tabId });
    } catch (err) {
      log.warn("background: refresh_comments_inbox dispatch failed", { err: String(err) });
    }
    return;
  }
  if (msg.scope === "post" || msg.scope === "deep_post") {
    if (msg.thread_key === undefined) {
      log.warn("background: refresh_request scope=post without thread_key");
      return;
    }
    const tabId = await findCommentsMonitorTabId();
    if (tabId === null) {
      log.warn("background: no comments-monitor tab for post refresh", { meta_post_id: msg.thread_key });
      return;
    }
    try {
      await chrome.tabs.sendMessage(tabId, {
        kind: "refresh_post",
        meta_post_id: msg.thread_key,
        deep: msg.scope === "deep_post",
      });
      log.info("background: dispatched refresh_post", { tabId, meta_post_id: msg.thread_key });
    } catch (err) {
      log.warn("background: refresh_post dispatch failed", { err: String(err) });
    }
    return;
  }
}

const COMMENTS_INBOX_URL_PATTERN = "https://business.facebook.com/latest/inbox/instagram*";

// Locate the comments-monitor tab. Skip /inbox/instagram_direct (DMs).
async function findCommentsMonitorTabId(): Promise<number | null> {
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

log.info("background: module loaded");

let client: WsClient | null = null;
let lastState: ConnState = "disconnected";
// Guards against the SW firing onStartup + onInstalled + module top-level
// in quick succession on fresh install, each starting its own boot() and
// each creating a parallel WsClient.
let bootPromise: Promise<void> | null = null;
function bootOnce(): Promise<void> {
  if (bootPromise !== null) return bootPromise;
  bootPromise = boot().catch((e) => {
    log.warn("background: boot failed", e);
    bootPromise = null; // allow retry on next trigger
  });
  return bootPromise;
}

// Wires up state + message listeners on a fresh WsClient. Centralized so
// the boot path and rebind_secret path can't drift — previously rebind
// missed startIdleAlarm/startTabValidator/startReaperAlarm/reconcile and
// dropped outbound_reply + outbound_comment_reply messages on the floor
// until the next SW restart.
function attachClientHandlers(c: WsClient): void {
  c.onState((s) => {
    const prev = lastState;
    lastState = s;
    if (prev !== "connected" && s === "connected") {
      log.info("background: ws connected — wiring services");
      void ensureMainTabs();
      startTabSupervisor();
      startIdleAlarm();
      startTabValidator({ listWorkerTabs, closeWorkerTab });
      startReaperAlarm();
      void reconcileFromStorage();
    }
  });
  c.onMessage((m) => {
    if (m.type === "refresh_request") {
      log.info("background: refresh_request", { scope: m.scope, thread_key: m.thread_key });
      void dispatchRefresh(m);
    } else if (m.type === "outbound_reply") {
      log.info("background: outbound_reply", {
        sender_handle: m.sender_handle,
        text_preview: m.text.slice(0, 40),
      });
      void dispatchOutboundReply(m);
    } else if (m.type === "outbound_comment_reply") {
      log.info("background: outbound_comment_reply", {
        meta_post_id: m.meta_post_id,
        commenter_handle: m.commenter_handle,
        text_preview: m.text.slice(0, 40),
      });
      void dispatchOutboundCommentReply(m);
    }
  });
}

async function boot(): Promise<void> {
  log.info("background: boot start");
  const secret = await getSecret();
  if (!secret) {
    log.warn("background: no secret — not paired yet");
    return;
  }
  log.info("background: secret bound (length=" + secret.length + ")");
  client = new WsClient(secret);
  attachClientHandlers(client);
  client.start();
  log.info("background: ws client started");
}

async function dispatchOutboundReply(m: OutboundReplyMsg): Promise<void> {
  // Ensure a worker tab exists for the recipient (LRU may have evicted it).
  // ensureWorkerTabs is idempotent — no-op if already open.
  await ensureWorkerTabs([m.sender_handle]);

  // Wait briefly for the freshly-opened tab to register itself + load the
  // thread. Worker tabs report ready when thread-scraper detects the detail
  // pane. For now we just poll the mapping for up to 15s.
  let tabId: number | null = null;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    tabId = getTabIdForSender(m.sender_handle);
    if (tabId !== null) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  if (tabId === null) {
    log.warn("background: outbound_reply — no worker tab for sender", { sender: m.sender_handle });
    reportSendResult(m.platform, m.sender_handle, false, "no_worker_tab");
    return;
  }

  // Give the tab a short additional grace period to allow the thread DOM
  // to finish hydrating (the editor + Submit button mount slightly after
  // the detail pane).
  await new Promise((r) => setTimeout(r, 1500));

  try {
    const result = (await chrome.tabs.sendMessage(tabId, {
      kind: "send_reply",
      text: m.text,
      expected_sender: m.sender_handle,
      ...(Array.isArray(m.messages) && m.messages.length > 1 ? { messages: m.messages } : {}),
      ...(m.mark_done === true ? { mark_done: true } : {}),
    })) as {
      ok?: boolean;
      reason?: string;
      sent_count?: number;
      mark_done_clicked?: boolean;
    };
    log.info("background: send_reply result", { sender: m.sender_handle, result });
    reportSendResult(m.platform, m.sender_handle, result?.ok === true, result?.reason);
    // If we asked for Move-to-Done and the click landed, the conversation is
    // archived in BS — close the worker tab so the per-sender LRU map drops
    // it and a future inbound spawns a fresh tab if needed.
    if (m.mark_done === true && result?.ok === true && result.mark_done_clicked === true) {
      log.info("background: closing worker tab after mark_done", { tabId, sender: m.sender_handle });
      await new Promise((r) => setTimeout(r, 600));
      void closeWorkerTab(tabId);
    }
  } catch (e) {
    log.warn("background: send_reply dispatch failed", e);
    reportSendResult(m.platform, m.sender_handle, false, e instanceof Error ? e.message : String(e));
  }
}

async function dispatchOutboundCommentReply(m: OutboundCommentReplyMsg): Promise<void> {
  const tabId = await findCommentsMonitorTabId();
  if (tabId === null) {
    log.warn("background: outbound_comment_reply — no comments-monitor tab");
    reportSendResult("instagram", m.commenter_handle, false, "no_comments_monitor_tab");
    return;
  }
  try {
    const result = (await chrome.tabs.sendMessage(tabId, {
      kind: "send_comment_reply",
      payload: m,
    })) as { ok?: boolean; reason?: string; sent_count?: number };
    log.info("background: send_comment_reply result", {
      meta_post_id: m.meta_post_id,
      commenter: m.commenter_handle,
      result,
    });
    reportSendResult("instagram", m.commenter_handle, result?.ok === true, result?.reason);
  } catch (e) {
    log.warn("background: send_comment_reply dispatch failed", e);
    reportSendResult("instagram", m.commenter_handle, false, e instanceof Error ? e.message : String(e));
  }
}

function reportSendResult(
  platform: SendResultMsg["platform"],
  sender_handle: string,
  ok: boolean,
  reason?: string,
): void {
  if (!client) return;
  const msg: SendResultMsg = {
    type: "send_result",
    platform,
    sender_handle,
    ok,
    ...(reason !== undefined ? { error: reason } : {}),
  };
  client.send(msg);
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const kind = typeof msg?.kind === "string" ? msg.kind : "<unknown>";
  log.info("background: runtime.onMessage", { kind, fromTabId: _sender.tab?.id ?? null });
  if (msg?.kind === "get_state") {
    sendResponse({ state: lastState });
    return true;
  }
  if (msg?.kind === "get_reload_interval") {
    void getReloadIntervalMinutes().then((minutes) => sendResponse({ minutes }));
    return true;
  }
  if (msg?.kind === "set_reload_interval") {
    const m = typeof msg.minutes === "number" ? msg.minutes : NaN;
    void setReloadIntervalMinutes(m).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.kind === "reload_main_tabs_now") {
    void reloadMainTabsNow().then((r) => sendResponse(r));
    return true;
  }
  if (msg?.kind === "ensure_main_tabs_now") {
    void ensureMainTabs().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg?.kind === "home_snapshot") {
    if (client) {
      const payload = (msg.payload ?? {}) as Record<string, unknown>;
      client.send({ type: "home_snapshot", ...payload } as HomeSnapshotMsg);
      log.info("background: forwarded home_snapshot");
    } else {
      log.warn("background: home_snapshot dropped — no WS client");
    }
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.kind === "instagram_posts_snapshot") {
    if (client) {
      const payload = (msg.payload ?? {}) as Record<string, unknown>;
      client.send({ type: "instagram_posts_snapshot", ...payload } as InstagramPostsSnapshotMsg);
      log.info("background: forwarded instagram_posts_snapshot", {
        count: Array.isArray(payload.posts) ? (payload.posts as unknown[]).length : 0,
      });
    } else {
      log.warn("background: instagram_posts_snapshot dropped — no WS client");
    }
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.kind === "instagram_post_detail_snapshot") {
    if (client) {
      const payload = (msg.payload ?? {}) as Record<string, unknown>;
      // The payload from the content script is the ScrapedPostDetail shape;
      // we attach the WS message type and let the schema validator on the
      // server confirm it.
      client.send({
        type: "instagram_post_detail_snapshot",
        scraped_at: new Date().toISOString(),
        ...payload,
      } as InstagramPostDetailSnapshotMsg);
      log.info("background: forwarded instagram_post_detail_snapshot", {
        meta_post_id: payload.meta_post_id ?? null,
        comments: Array.isArray(payload.comments) ? (payload.comments as unknown[]).length : 0,
      });
    } else {
      log.warn("background: instagram_post_detail_snapshot dropped — no WS client");
    }
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.kind === "inbox_list_snapshot") {
    const payload = (msg.payload ?? {}) as Record<string, unknown>;
    if (client) {
      client.send({ type: "inbox_list_snapshot", ...payload } as InboxListSnapshotMsg);
      log.info("background: forwarded inbox_list_snapshot");
    } else {
      log.warn("background: inbox_list_snapshot dropped — no WS client");
    }
    const threads = Array.isArray(payload.threads)
      ? (payload.threads as Array<{ sender_name?: string }>)
      : [];
    const senders = threads
      .map((t) => t.sender_name)
      .filter((s): s is string => typeof s === "string" && s.length > 0);
    if (senders.length > 0) void ensureWorkerTabs(senders);
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.kind === "thread_messages") {
    if (client) {
      const payload = (msg.payload ?? {}) as Record<string, unknown>;
      client.send({ type: "thread_messages", ...payload } as ThreadMessagesMsg);
      log.info("background: forwarded thread_messages", {
        count: Array.isArray(payload.messages) ? (payload.messages as unknown[]).length : 0,
      });
    } else {
      log.warn("background: thread_messages dropped — no WS client");
    }
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.kind === "thread_activity_ping") {
    const payload = msg.payload as { sender_name?: string } | undefined;
    if (payload?.sender_name) markActivity(payload.sender_name);
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.kind === "claim_sender") {
    const tabId = _sender.tab?.id;
    if (typeof tabId !== "number") {
      sendResponse({ sender_name: null, reason: "no_tab_id" });
      return true;
    }
    const sender_name = getSenderForTab(tabId);
    sendResponse({ sender_name, is_worker: isWorkerTab(tabId) });
    return true;
  }
  if (msg?.kind === "rebind_secret") {
    void (async () => {
      const s = await getSecret();
      if (s && client) {
        log.info("background: rebind_secret — updating existing client");
        client.setSecret(s);
      } else if (s) {
        log.info("background: rebind_secret — creating new client");
        client = new WsClient(s);
        attachClientHandlers(client);
        client.start();
      } else {
        log.warn("background: rebind_secret — no secret in storage");
      }
      sendResponse({ ok: true });
    })();
    return true;
  }
  return false;
});

const KEEPALIVE_ALARM = "personae-keepalive";

chrome.alarms.onAlarm.addListener((alarm) => {
  log.info("background: alarm fired", { name: alarm.name });
  if (alarm.name === KEEPALIVE_ALARM) {
    void ensureConnected();
  } else if (alarm.name === THREAD_TAB_IDLE_ALARM) {
    void maybeCloseIdle();
  } else if (alarm.name === TAB_VALIDATOR_ALARM) {
    void runValidationPass();
  } else if (alarm.name === WORKER_TAB_REAPER_ALARM) {
    void runReaperPass();
  } else if (alarm.name === TAB_ENSURE_ALARM) {
    void ensureMainTabs();
  } else if (alarm.name === TAB_RELOAD_ALARM) {
    void maybeReloadMainTabs();
  }
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "personae-keepalive") return;
  log.info("background: keepalive port connected", { senderTabId: port.sender?.tab?.id });
  if (!client) void bootOnce();
  port.onDisconnect.addListener(() => {
    log.info("background: keepalive port disconnected", { senderTabId: port.sender?.tab?.id });
  });
});

chrome.runtime.onStartup.addListener(() => {
  log.info("background: runtime.onStartup");
  void scheduleAlarms();
  void bootOnce();
});

chrome.runtime.onInstalled.addListener(() => {
  log.info("background: runtime.onInstalled");
  void scheduleAlarms();
  void bootOnce();
});

async function scheduleAlarms(): Promise<void> {
  await chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
  log.info("background: alarms scheduled", { KEEPALIVE_ALARM });
}

async function ensureConnected(): Promise<void> {
  log.info("background: ensureConnected check", { hasClient: client !== null, state: lastState });
  if (!client) {
    log.info("background: ensureConnected — no client, booting");
    await bootOnce();
    return;
  }
  if (lastState !== "connected" && lastState !== "connecting") {
    log.info("background: ensureConnected — nudging client.start()");
    client.start();
  }
}

void scheduleAlarms();
void bootOnce();
