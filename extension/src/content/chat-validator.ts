// extension/src/content/chat-validator.ts
// Worker-tab on-demand deep rescrape. Listens for { kind: "deep_rescrape" }
// runtime messages — when one arrives we:
//   1. find the message-list region
//   2. scroll to TOP, wait 1.5s for older bubbles to virtualise in
//   3. repeat top-scroll until bubble count stabilises (or 6 passes)
//   4. scroll to BOTTOM, wait 500ms
//   5. scrape ALL visible bubbles (no tail slice)
//   6. push a single thread_messages runtime message — the SW's
//      "[existing-not-in-incoming] + [incoming]" merge handles ordering.
// One install per worker tab; the standalone listener is registered when
// this module is imported from business-suite.ts (worker role only).

import { log } from "../shared/logger.js";
import {
  scrapeHeader,
  scrapeMessages,
  scrollRegionToBottom,
  scrollRegionToTop,
  type ThreadMessage,
  type ThreadMessagesPayload,
} from "./thread-scraper.js";

const TOP_WAIT_MS = 1_500;
const BOTTOM_WAIT_MS = 500;
const MAX_TOP_SCROLLS = 6;
const MAX_STABLE_PASSES = 2;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findRegion(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="region"][aria-label*="Message list"]');
}

function countBubbles(region: HTMLElement): number {
  return region.querySelectorAll("[data-message-id]").length;
}

async function deepRescrape(
  expectedSender?: string,
): Promise<{ ok: boolean; count: number; reason?: string }> {
  const region = findRegion();
  if (region === null) return { ok: false, count: 0, reason: "no_region" };

  // Cross-thread guard BEFORE the expensive scroll-to-top loop. The worker
  // tab the SW routed us to may currently be showing a different thread
  // than the one the operator asked to validate (BS auto-switches; user
  // navigated; tab landed on a stale URL). Bail rather than push
  // messages under the wrong thread_key.
  if (expectedSender !== undefined) {
    const earlyHeader = scrapeHeader();
    if (earlyHeader === null) return { ok: false, count: 0, reason: "no_header" };
    if (earlyHeader.participant_name.trim().toLowerCase() !== expectedSender.trim().toLowerCase()) {
      log.warn("chat-validator: open thread doesn't match expected sender — aborting", {
        expected: expectedSender,
        open: earlyHeader.participant_name,
      });
      return {
        ok: false,
        count: 0,
        reason: `cross_thread: open=${earlyHeader.participant_name} expected=${expectedSender}`,
      };
    }
  }

  // Step 2/3: scroll-to-top loop
  let prev = countBubbles(region);
  let stable = 0;
  for (let i = 0; i < MAX_TOP_SCROLLS; i++) {
    await scrollRegionToTop(region);
    await sleep(TOP_WAIT_MS);
    const next = countBubbles(region);
    log.info("chat-validator: top-scroll pass", { i, prev, next });
    if (next === prev) {
      stable += 1;
      if (stable >= MAX_STABLE_PASSES) break;
    } else {
      stable = 0;
    }
    prev = next;
  }

  // Step 4: back to bottom
  await scrollRegionToBottom(region);
  await sleep(BOTTOM_WAIT_MS);

  // Step 5: full scrape (no tail)
  const header = scrapeHeader();
  if (header === null) return { ok: false, count: 0, reason: "no_header" };
  // Re-verify after the scroll loop in case BS swapped threads mid-scrape.
  if (
    expectedSender !== undefined &&
    header.participant_name.trim().toLowerCase() !== expectedSender.trim().toLowerCase()
  ) {
    return {
      ok: false,
      count: 0,
      reason: `cross_thread_post_scroll: open=${header.participant_name} expected=${expectedSender}`,
    };
  }
  const all: ThreadMessage[] = scrapeMessages(region, { tail_limit: null });

  const payload: ThreadMessagesPayload = {
    platform: "instagram",
    scraped_at: new Date().toISOString(),
    thread_key: header.participant_name,
    participant_name: header.participant_name,
    messages: all,
    replace: true,
  };
  if (header.participant_avatar_url !== undefined) {
    payload.participant_avatar_url = header.participant_avatar_url;
  }
  log.info("chat-validator: pushing deep thread_messages (replace)", {
    participant: header.participant_name,
    count: all.length,
  });
  void chrome.runtime.sendMessage({ kind: "thread_messages", payload });
  void chrome.runtime.sendMessage({
    kind: "thread_activity_ping",
    payload: { sender_name: header.participant_name },
  });
  return { ok: true, count: all.length };
}

let installed = false;

export function installChatValidator(): void {
  if (installed) return;
  installed = true;
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.kind !== "deep_rescrape") return false;
    const expectedSender = typeof msg.expected_sender === "string" ? msg.expected_sender : undefined;
    log.info("chat-validator: deep_rescrape requested", { expected_sender: expectedSender ?? null });
    deepRescrape(expectedSender)
      .then((result) => sendResponse(result))
      .catch((err) => {
        log.warn("chat-validator: deep_rescrape threw", err);
        sendResponse({ ok: false, count: 0, reason: String(err) });
      });
    return true; // async response
  });
  log.info("chat-validator: listener installed");
}
