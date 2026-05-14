// extension/src/background/index.ts
// Thin SW orchestrator. Boots the WS client, then on each connect transition
// wires up the service singletons (tab supervisor, worker-tabs, validator).
// Runtime message dispatch lives in a handler map; per-message-type business
// logic lives under ./dispatch/.

import { WsClient } from "./ws-client.js";
import {
  ensureMainTabs,
  getReloadIntervalMinutes,
  maybeReloadMainTabs,
  reloadMainTabsNow,
  setReloadIntervalMinutes,
  startTabSupervisor,
  TAB_ENSURE_ALARM,
  TAB_RELOAD_ALARM,
} from "./services/tab-supervisor.js";
import {
  ensureWorkerTabs,
  getSenderForTab,
  isWorkerTab,
  markActivity,
  markReady,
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
import { dispatchRefresh } from "./dispatch/refresh.js";
import { dispatchOutboundReply, dispatchOutboundCommentReply } from "./dispatch/outbound.js";
import { getSecret } from "../shared/storage.js";
import { log } from "../shared/logger.js";
import { parseMessage } from "@personae/extension-bridge";
import type { ConnState } from "./ws-client.js";
import type { WsMessage } from "@personae/extension-bridge";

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
// the boot path and rebind_secret path can't drift.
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
      void dispatchOutboundReply(m, client);
    } else if (m.type === "outbound_comment_reply") {
      log.info("background: outbound_comment_reply", {
        meta_post_id: m.meta_post_id,
        commenter_handle: m.commenter_handle,
        text_preview: m.text.slice(0, 40),
      });
      void dispatchOutboundCommentReply(m, client);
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

// ── runtime message dispatch ─────────────────────────────────────────────

// Forward a WS-bound snapshot from a content script through the active
// client. Validates the payload against the wire schema before sending —
// previously we'd cast and send blindly, letting the server kick us off
// the socket if the shape was off. Now invalid payloads are dropped with
// a clear reason in the response so the content script knows.
function forwardWs(
  type: WsMessage["type"],
  payload: Record<string, unknown>,
  extras?: Record<string, unknown>,
): { ok: boolean; reason?: string } {
  if (!client) {
    log.warn("background: " + type + " dropped — no WS client");
    return { ok: true }; // not a payload error; just no transport
  }
  const candidate = { type, ...extras, ...payload };
  const parsed = parseMessage(candidate);
  if (!parsed.success) {
    log.warn("background: " + type + " failed schema validation", {
      issues: parsed.error.issues.slice(0, 5),
    });
    return { ok: false, reason: "invalid_payload" };
  }
  client.send(parsed.data);
  log.info("background: forwarded " + type);
  return { ok: true };
}

type Handler = (
  msg: { kind: string; [k: string]: unknown },
  sender: chrome.runtime.MessageSender,
) => Promise<unknown> | unknown;

const handlers: Record<string, Handler> = {
  get_state: () => ({ state: lastState }),
  get_reload_interval: async () => ({ minutes: await getReloadIntervalMinutes() }),
  set_reload_interval: async (msg) => {
    const m = typeof msg.minutes === "number" ? msg.minutes : Number.NaN;
    await setReloadIntervalMinutes(m);
    return { ok: true };
  },
  reload_main_tabs_now: () => reloadMainTabsNow(),
  ensure_main_tabs_now: async () => {
    await ensureMainTabs();
    return { ok: true };
  },
  home_snapshot: (msg) => forwardWs("home_snapshot", (msg.payload ?? {}) as Record<string, unknown>),
  instagram_posts_snapshot: (msg) =>
    forwardWs("instagram_posts_snapshot", (msg.payload ?? {}) as Record<string, unknown>),
  instagram_post_detail_snapshot: (msg) =>
    forwardWs("instagram_post_detail_snapshot", (msg.payload ?? {}) as Record<string, unknown>, {
      scraped_at: new Date().toISOString(),
    }),
  inbox_list_snapshot: (msg) => {
    const payload = (msg.payload ?? {}) as Record<string, unknown>;
    forwardWs("inbox_list_snapshot", payload);
    const threads = Array.isArray(payload.threads)
      ? (payload.threads as Array<{ sender_name?: string }>)
      : [];
    const senders = threads
      .map((t) => t.sender_name)
      .filter((s): s is string => typeof s === "string" && s.length > 0);
    if (senders.length > 0) void ensureWorkerTabs(senders);
    return { ok: true };
  },
  thread_messages: (msg) => forwardWs("thread_messages", (msg.payload ?? {}) as Record<string, unknown>),
  thread_activity_ping: (msg) => {
    const payload = msg.payload as { sender_name?: string } | undefined;
    if (payload?.sender_name) markActivity(payload.sender_name);
    return { ok: true };
  },
  worker_ready: (msg) => {
    const payload = msg.payload as { sender_name?: string } | undefined;
    if (payload?.sender_name) markReady(payload.sender_name);
    return { ok: true };
  },
  claim_sender: (_msg, sender) => {
    const tabId = sender.tab?.id;
    if (typeof tabId !== "number") return { sender_name: null, reason: "no_tab_id" };
    return { sender_name: getSenderForTab(tabId), is_worker: isWorkerTab(tabId) };
  },
  rebind_secret: async () => {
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
    return { ok: true };
  },
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const kind = typeof msg?.kind === "string" ? msg.kind : "";
  const handler = handlers[kind];
  if (!handler) return false;
  log.info("background: runtime.onMessage", { kind, fromTabId: sender.tab?.id ?? null });
  Promise.resolve(handler(msg, sender))
    .then((resp) => sendResponse(resp))
    .catch((err) => {
      log.warn("background: handler threw", { kind, err: String(err) });
      sendResponse({ ok: false, error: String(err) });
    });
  return true; // keep sendResponse channel open for async resolution
});

// ── alarms + lifecycle ──────────────────────────────────────────────────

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
