// extension/src/background/dispatch/outbound.ts
// Handles server-pushed outbound_reply (DMs) and outbound_comment_reply
// (IG comments). Each dispatcher ensures the right tab exists, waits for
// it to be ready, sends the runtime message, and forwards the result back
// to the server via send_result.

import { log } from "../../shared/logger.js";
import {
  closeWorkerTab,
  ensureWorkerTabs,
  getTabIdForSender,
  isWorkerReady,
  pinSender,
  unpinSender,
} from "../services/worker-tabs.js";
import { findCommentsMonitorTabId } from "./refresh.js";
import type { WsClient } from "../ws-client.js";
import type { OutboundCommentReplyMsg, OutboundReplyMsg, SendResultMsg } from "@personae/extension-bridge";

function reportSendResult(
  client: WsClient | null,
  platform: SendResultMsg["platform"],
  sender_handle: string,
  ok: boolean,
  reason?: string,
): void {
  if (client === null) return;
  const msg: SendResultMsg = {
    type: "send_result",
    platform,
    sender_handle,
    ok,
    ...(reason !== undefined ? { error: reason } : {}),
  };
  client.send(msg);
}

export async function dispatchOutboundReply(m: OutboundReplyMsg, client: WsClient | null): Promise<void> {
  // Pin the sender so a concurrent dispatch for a DIFFERENT sender can't
  // LRU-evict the worker tab we're about to send to. Unpin in finally
  // regardless of outcome.
  pinSender(m.sender_handle);
  try {
    await ensureWorkerTabs([m.sender_handle]);

    // Wait for the worker tab to register AND signal worker_ready (the
    // thread-scraper emits this after the detail pane mounts). Previously
    // we slept a fixed 1500ms after registration — brittle on slow
    // connections, unnecessary delay on fast ones.
    let tabId: number | null = null;
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      tabId = getTabIdForSender(m.sender_handle);
      if (tabId !== null && isWorkerReady(m.sender_handle)) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    if (tabId === null) {
      log.warn("outbound: no worker tab for sender", { sender: m.sender_handle });
      reportSendResult(client, m.platform, m.sender_handle, false, "no_worker_tab");
      return;
    }
    if (!isWorkerReady(m.sender_handle)) {
      log.warn("outbound: worker tab not ready", { sender: m.sender_handle });
      // Proceed anyway — the content script will checkOpenThread before typing
      // and bail with a clear reason if the thread isn't loaded yet.
    }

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
      log.info("outbound: send_reply result", { sender: m.sender_handle, result });
      reportSendResult(client, m.platform, m.sender_handle, result?.ok === true, result?.reason);
      // If we asked for Move-to-Done and the click landed, the conversation
      // is archived in BS — close the worker tab so the per-sender LRU map
      // drops it and a future inbound spawns a fresh tab if needed.
      if (m.mark_done === true && result?.ok === true && result.mark_done_clicked === true) {
        log.info("outbound: closing worker tab after mark_done", { tabId, sender: m.sender_handle });
        await new Promise((r) => setTimeout(r, 600));
        void closeWorkerTab(tabId);
      }
    } catch (e) {
      log.warn("outbound: send_reply dispatch failed", e);
      reportSendResult(
        client,
        m.platform,
        m.sender_handle,
        false,
        e instanceof Error ? e.message : String(e),
      );
    }
  } finally {
    unpinSender(m.sender_handle);
  }
}

export async function dispatchOutboundCommentReply(
  m: OutboundCommentReplyMsg,
  client: WsClient | null,
): Promise<void> {
  const tabId = await findCommentsMonitorTabId();
  if (tabId === null) {
    log.warn("outbound: no comments-monitor tab");
    reportSendResult(client, "instagram", m.commenter_handle, false, "no_comments_monitor_tab");
    return;
  }
  try {
    const result = (await chrome.tabs.sendMessage(tabId, {
      kind: "send_comment_reply",
      payload: m,
    })) as { ok?: boolean; reason?: string; sent_count?: number };
    log.info("outbound: send_comment_reply result", {
      meta_post_id: m.meta_post_id,
      commenter: m.commenter_handle,
      result,
    });
    reportSendResult(client, "instagram", m.commenter_handle, result?.ok === true, result?.reason);
  } catch (e) {
    log.warn("outbound: send_comment_reply dispatch failed", e);
    reportSendResult(
      client,
      "instagram",
      m.commenter_handle,
      false,
      e instanceof Error ? e.message : String(e),
    );
  }
}
