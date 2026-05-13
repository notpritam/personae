// extension/src/background/index.ts
// Service-worker entry. Owns the WsClient singleton and routes outbound_reply to the active Business Suite tab.

import { WsClient } from "./ws-client.js";
import { startInboxTabSupervisor } from "./inbox-tab.js";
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

void boot();
