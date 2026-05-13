// extension/src/background/index.ts
// Service-worker entry. Owns the WsClient singleton and routes outbound_reply to the active Business Suite tab.

import { WsClient } from "./ws-client.js";
import { ensureAllTabs, startTabSupervisor, getInboxTabId, getHomeTabId } from "./tab-supervisor.js";
import { spawnWorkerTab, isWorkerTab } from "./worker-tabs.js";
import { getSecret } from "../shared/storage.js";
import { log } from "../shared/logger.js";
import type { ConnState } from "./ws-client.js";
import type { OutboundReplyMsg, WsMessage } from "@personae/extension-bridge";

log.info("background: module loaded");

let client: WsClient | null = null;
let lastState: ConnState = "disconnected";

async function boot(): Promise<void> {
  log.info("background: boot start");
  const secret = await getSecret();
  if (!secret) {
    log.warn("background: no secret — not paired yet");
    return;
  }
  log.info("background: secret bound (length=" + secret.length + ")");
  client = new WsClient(secret);
  client.onState((s) => {
    lastState = s;
  });
  client.onMessage((msg) => {
    if (msg.type === "outbound_reply") void forwardToContentScript(msg);
  });
  client.start();
  log.info("background: ws client started");
  startTabSupervisor();
  log.info("background: tab supervisor started");
}

async function forwardToContentScript(msg: OutboundReplyMsg): Promise<void> {
  const tabs = await chrome.tabs.query({ url: "https://business.facebook.com/latest/inbox/*" });
  const targetTabId = tabs[0]?.id;
  log.info("background: forward outbound_reply", {
    tabId: targetTabId ?? null,
    platform: msg.platform,
    sender_handle: msg.sender_handle,
  });
  if (tabs.length === 0 || typeof targetTabId !== "number") {
    log.warn("background: no Business Suite tab open for outbound_reply");
    client?.send({
      type: "send_result",
      platform: msg.platform,
      sender_handle: msg.sender_handle,
      ok: false,
      error: "no Business Suite tab open",
    });
    return;
  }
  try {
    const resp = (await chrome.tabs.sendMessage(targetTabId, {
      kind: "outbound_reply",
      payload: msg,
    })) as { ok?: boolean; error?: string } | undefined;
    log.info("background: outbound_reply send result", {
      tabId: targetTabId,
      ok: resp?.ok === true,
      error: resp?.error,
    });
    client?.send({
      type: "send_result",
      platform: msg.platform,
      sender_handle: msg.sender_handle,
      ok: resp?.ok === true,
      error: resp?.ok === true ? undefined : resp?.error,
    });
  } catch (err) {
    log.warn("background: outbound_reply send threw", { tabId: targetTabId, err: String(err) });
    client?.send({
      type: "send_result",
      platform: msg.platform,
      sender_handle: msg.sender_handle,
      ok: false,
      error: String(err),
    });
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const kind = typeof msg?.kind === "string" ? msg.kind : "<unknown>";
  log.info("background: runtime.onMessage", { kind, fromTabId: _sender.tab?.id ?? null });
  if (msg?.kind === "inbound_dm") {
    client?.send(msg.payload as WsMessage);
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.kind === "new_activity") {
    const payload = msg.payload as { thread_url: string; thread_id: string };
    void spawnWorkerTab(payload.thread_url, payload.thread_id);
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.kind === "inbox_snapshot") {
    const payload = msg.payload as {
      threads: Array<{
        thread_key: string;
        sender_name: string;
        snippet: string;
        last_activity_ts?: string;
        avatar_url?: string;
        unread?: boolean;
      }>;
    };
    client?.send({
      type: "inbox_snapshot",
      platform: "instagram",
      threads: payload.threads.map((t) => ({
        thread_key: t.thread_key,
        sender_name: t.sender_name,
        snippet: t.snippet,
        last_activity_ts: t.last_activity_ts ?? new Date().toISOString(),
        ...(t.avatar_url !== undefined ? { avatar_url: t.avatar_url } : {}),
        ...(t.unread !== undefined ? { unread: t.unread } : {}),
      })),
    });
    log.info("background: forwarded inbox_snapshot", { count: payload.threads.length });
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.kind === "is_worker_tab") {
    const senderId = _sender.tab?.id;
    sendResponse({ worker: typeof senderId === "number" ? isWorkerTab(senderId) : false });
    return true;
  }
  if (msg?.kind === "get_state") {
    sendResponse({ state: lastState });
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
const REFRESH_ALARM = "personae-inbox-refresh";

// Register listeners at top level so they survive SW termination.
chrome.alarms.onAlarm.addListener((alarm) => {
  log.info("background: alarm fired", { name: alarm.name });
  if (alarm.name === KEEPALIVE_ALARM) {
    void ensureConnected();
  } else if (alarm.name === REFRESH_ALARM) {
    void refreshAllTabs();
  }
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "personae-keepalive") return;
  log.info("background: keepalive port connected", { senderTabId: port.sender?.tab?.id });
  if (!client) void boot();
  port.onDisconnect.addListener(() => {
    log.info("background: keepalive port disconnected", { senderTabId: port.sender?.tab?.id });
  });
});

chrome.runtime.onStartup.addListener(() => {
  log.info("background: runtime.onStartup");
  void scheduleAlarms();
  void boot();
});

chrome.runtime.onInstalled.addListener(() => {
  log.info("background: runtime.onInstalled");
  void scheduleAlarms();
  void boot();
});

async function scheduleAlarms(): Promise<void> {
  // 0.5 = 30s. MV3 floor for unpacked is 30s; production floor is 60s — fine either way.
  await chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
  await chrome.alarms.create(REFRESH_ALARM, { periodInMinutes: 5 });
  log.info("background: alarms scheduled", { KEEPALIVE_ALARM, REFRESH_ALARM });
}

async function ensureConnected(): Promise<void> {
  log.info("background: ensureConnected check", { hasClient: client !== null, state: lastState });
  // If client missing OR not connected, re-boot. boot() reads the latest
  // secret from storage and starts a fresh WsClient if needed.
  if (!client) {
    log.info("background: ensureConnected — no client, booting");
    await boot();
    return;
  }
  if (lastState !== "connected" && lastState !== "connecting") {
    log.info("background: ensureConnected — nudging client.start()");
    // Nudge the client to retry — start() is idempotent (it triggers connect()
    // which checks readyState).
    client.start();
  }
}

async function refreshAllTabs(): Promise<void> {
  const inboxId = getInboxTabId();
  const homeId = getHomeTabId();
  log.info("refresh: tick", { inboxId, homeId });
  if (inboxId !== null) {
    try {
      await chrome.tabs.reload(inboxId);
      log.info("refresh: inbox reloaded", { tabId: inboxId });
    } catch (err) {
      log.warn("refresh: inbox reload failed", { tabId: inboxId, err: String(err) });
    }
  }
  if (homeId !== null) {
    try {
      await chrome.tabs.reload(homeId);
      log.info("refresh: home reloaded", { tabId: homeId });
    } catch (err) {
      log.warn("refresh: home reload failed", { tabId: homeId, err: String(err) });
    }
  }
  // Ensure both tabs exist after reload (in case one was closed between alarms).
  await ensureAllTabs();
}

void scheduleAlarms();
void boot();
