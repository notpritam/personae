// extension/src/content/dom-observer.ts
// MutationObserver-based DM observer for Meta Business Suite.
// Anchored on Appendix A.6 of the phase-6 plan.

import type { InboundDmMsg } from "@personae/extension-bridge";
import {
  findConversationRoot,
  detectChannel,
  findMessageRegion,
  findMessageBubbles,
  getMessageId,
  isOutbound,
  extractMessageText,
  readContactDisplay,
  readContactHandle,
} from "./selectors.js";
import { log } from "../shared/logger.js";

export interface ObserverOpts {
  onInbound: (m: InboundDmMsg) => void;
  marker: string;
}

/**
 * Starts a MutationObserver on the active conversation's message region.
 * Returns a disconnect function that stops the observer.
 */
export function startObserver(opts: ObserverOpts): () => void {
  log.info("dom-observer: starting");
  const root = findConversationRoot();
  if (!root) return () => undefined;

  const channel = detectChannel(root);
  if (!channel) {
    log.warn("dom-observer: unknown channel — observer not started");
    return () => undefined;
  }

  const region = findMessageRegion(root);
  if (!region) return () => undefined;

  const display = readContactDisplay();
  const handle = readContactHandle();
  if (!display || !handle) return () => undefined;

  log.info("dom-observer: bound", { channel, display, handle });

  // Seed seenIds with existing backlog bubbles AND replay each visible inbound
  // bubble through onInbound. The crawler may have just clicked into a thread
  // whose unread message is already in the DOM at attach time; without replay
  // we would mark it seen and never forward it. Server dedups by message_id,
  // so repeated passes across crawl cycles are safe.
  const seenIds = new Set<string>();
  const existingBubbles = findMessageBubbles(region);
  let replayedInbound = 0;
  for (const bubble of existingBubbles) {
    const id = getMessageId(bubble);
    if (!id) continue;
    seenIds.add(id);

    if (isOutbound(bubble)) continue;
    const text = extractMessageText(bubble);
    if (!text && !bubble.querySelector("a")) continue;
    if (text.includes(opts.marker)) continue;

    replayedInbound++;
    opts.onInbound({
      type: "inbound_dm",
      platform: channel,
      thread_url: location.href,
      sender_handle: handle,
      sender_display: display,
      text,
      marker_present: false,
      occurred_at_ms: Date.now(),
      message_id: id,
    });
  }
  log.info("dom-observer: seeded backlog", {
    bubbleCount: existingBubbles.length,
    replayedInbound,
  });

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of Array.from(mutation.addedNodes)) {
        const candidates = collectBubbles(node);
        for (const bubble of candidates) {
          const id = getMessageId(bubble);
          if (!id) continue;
          if (seenIds.has(id)) continue;
          seenIds.add(id);

          if (isOutbound(bubble)) {
            log.info("dom-observer: skip outbound", { messageId: id });
            continue;
          }

          const text = extractMessageText(bubble);
          // Skip if empty AND no link descendants
          if (!text && !bubble.querySelector("a")) continue;
          // Loop prevention: skip if bot's own marker is present
          if (text.includes(opts.marker)) continue;

          log.info("dom-observer: new inbound", { messageId: id, textLen: text.length });
          opts.onInbound({
            type: "inbound_dm",
            platform: channel,
            thread_url: location.href,
            sender_handle: handle,
            sender_display: display,
            text,
            marker_present: false,
            occurred_at_ms: Date.now(),
            message_id: id,
          });
        }
      }
    }
  });

  observer.observe(region, { childList: true, subtree: true });

  return () => observer.disconnect();
}

/**
 * Collects all [data-message-id] elements from a mutation-added node,
 * including the node itself if it matches.
 */
function collectBubbles(node: Node): HTMLElement[] {
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const el = node as HTMLElement;
  const results: HTMLElement[] = [];
  if (el.hasAttribute("data-message-id")) {
    results.push(el);
  }
  results.push(...Array.from(el.querySelectorAll<HTMLElement>("[data-message-id]")));
  return results;
}
