// extension/src/background/index.ts
// Service-worker entry. Boots the WS client, opens the two Business Suite tabs
// once the WS confirms connected, and exposes runtime messages for the popup
// (get_state / rebind_secret). All scraping / outbound-reply / worker-tab
// logic was stripped — minimal scaffold awaiting rebuild.

import { WsClient } from "./ws-client.js";
import { openBusinessSuiteTabs } from "./tab-supervisor.js";
import { getSecret } from "../shared/storage.js";
import { log } from "../shared/logger.js";
import type { ConnState } from "./ws-client.js";
import type { HomeSnapshotMsg, InboxListSnapshotMsg } from "@personae/extension-bridge";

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
    const prev = lastState;
    lastState = s;
    if (prev !== "connected" && s === "connected") {
      log.info("background: ws connected — opening BS tabs");
      void openBusinessSuiteTabs();
    }
  });
  client.start();
  log.info("background: ws client started");
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const kind = typeof msg?.kind === "string" ? msg.kind : "<unknown>";
  log.info("background: runtime.onMessage", { kind, fromTabId: _sender.tab?.id ?? null });
  if (msg?.kind === "get_state") {
    sendResponse({ state: lastState });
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
  if (msg?.kind === "inbox_list_snapshot") {
    if (client) {
      const payload = (msg.payload ?? {}) as Record<string, unknown>;
      client.send({ type: "inbox_list_snapshot", ...payload } as InboxListSnapshotMsg);
      log.info("background: forwarded inbox_list_snapshot");
    } else {
      log.warn("background: inbox_list_snapshot dropped — no WS client");
    }
    sendResponse({ ok: true });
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
        client.onState((next) => {
          const prev = lastState;
          lastState = next;
          if (prev !== "connected" && next === "connected") {
            log.info("background: ws connected (post-rebind) — opening BS tabs");
            void openBusinessSuiteTabs();
          }
        });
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
  await chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 0.5 });
  log.info("background: alarms scheduled", { KEEPALIVE_ALARM });
}

async function ensureConnected(): Promise<void> {
  log.info("background: ensureConnected check", { hasClient: client !== null, state: lastState });
  if (!client) {
    log.info("background: ensureConnected — no client, booting");
    await boot();
    return;
  }
  if (lastState !== "connected" && lastState !== "connecting") {
    log.info("background: ensureConnected — nudging client.start()");
    client.start();
  }
}

void scheduleAlarms();
void boot();
