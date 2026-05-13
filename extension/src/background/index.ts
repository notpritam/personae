// extension/src/background/index.ts
// Service-worker entry. Owns the WsClient singleton and routes outbound_reply to the active Business Suite tab.

import { WsClient } from "./ws-client.js";
import { ensureInboxTab, startInboxTabSupervisor, getTrackedTabId } from "./inbox-tab.js";
import { spawnWorkerTab, isWorkerTab } from "./worker-tabs.js";
import { getSecret } from "../shared/storage.js";
import type { ConnState } from "./ws-client.js";
import type { OutboundReplyMsg, WsMessage } from "@personae/extension-bridge";

let client: WsClient | null = null;
let lastState: ConnState = "disconnected";

async function boot(): Promise<void> {
  const secret = await getSecret();
  if (!secret) return;
  client = new WsClient(secret);
  client.onState((s) => {
    lastState = s;
  });
  client.onMessage((msg) => {
    if (msg.type === "outbound_reply") void forwardToContentScript(msg);
  });
  client.start();
  startInboxTabSupervisor();
}

async function forwardToContentScript(msg: OutboundReplyMsg): Promise<void> {
  const tabs = await chrome.tabs.query({ url: "https://business.facebook.com/latest/inbox/*" });
  if (tabs.length === 0 || !tabs[0]?.id) {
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
    const resp = (await chrome.tabs.sendMessage(tabs[0].id, {
      kind: "outbound_reply",
      payload: msg,
    })) as { ok?: boolean; error?: string } | undefined;
    client?.send({
      type: "send_result",
      platform: msg.platform,
      sender_handle: msg.sender_handle,
      ok: resp?.ok === true,
      error: resp?.ok === true ? undefined : resp?.error,
    });
  } catch (err) {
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
      if (s && client) client.setSecret(s);
      else if (s) {
        client = new WsClient(s);
        client.start();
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
  if (alarm.name === KEEPALIVE_ALARM) {
    void ensureConnected();
  } else if (alarm.name === REFRESH_ALARM) {
    void refreshInboxTab();
  }
});

chrome.runtime.onStartup.addListener(() => {
  void scheduleAlarms();
  void boot();
});

chrome.runtime.onInstalled.addListener(() => {
  void scheduleAlarms();
  void boot();
});

async function scheduleAlarms(): Promise<void> {
  // 0.5 = 30s. MV3 floor for unpacked is 30s; production floor is 60s — fine either way.
  await chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
  await chrome.alarms.create(REFRESH_ALARM, { periodInMinutes: 5 });
}

async function ensureConnected(): Promise<void> {
  // If client missing OR not connected, re-boot. boot() reads the latest
  // secret from storage and starts a fresh WsClient if needed.
  if (!client) {
    await boot();
    return;
  }
  if (lastState !== "connected" && lastState !== "connecting") {
    // Nudge the client to retry — start() is idempotent (it triggers connect()
    // which checks readyState).
    client.start();
  }
}

async function refreshInboxTab(): Promise<void> {
  const id = getTrackedTabId();
  if (id === null) {
    // No tab tracked yet — make sure one exists.
    await ensureInboxTab();
    return;
  }
  try {
    await chrome.tabs.reload(id);
  } catch (err) {
    console.warn("[personae] refresh-inbox: reload failed; re-ensuring tab", err);
    await ensureInboxTab();
  }
}

void scheduleAlarms();
void boot();
