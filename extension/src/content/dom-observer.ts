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

export interface ObserverOpts {
  onInbound: (m: InboundDmMsg) => void;
  marker: string;
}

/**
 * Starts a MutationObserver on the active conversation's message region.
 * Returns a disconnect function that stops the observer.
 */
export function startObserver(opts: ObserverOpts): () => void {
  const root = findConversationRoot();
  if (!root) return () => undefined;

  const channel = detectChannel(root);
  if (!channel) {
    console.warn("[personae] unknown channel — observer not started");
    return () => undefined;
  }

  const region = findMessageRegion(root);
  if (!region) return () => undefined;

  const display = readContactDisplay();
  const handle = readContactHandle();
  if (!display || !handle) return () => undefined;

  // Seed seenIds with existing backlog bubbles so they are skipped.
  const seenIds = new Set<string>();
  for (const bubble of findMessageBubbles(region)) {
    const id = getMessageId(bubble);
    if (id) seenIds.add(id);
  }

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of Array.from(mutation.addedNodes)) {
        const candidates = collectBubbles(node);
        for (const bubble of candidates) {
          const id = getMessageId(bubble);
          if (!id) continue;
          if (seenIds.has(id)) continue;
          seenIds.add(id);

          if (isOutbound(bubble)) continue;

          const text = extractMessageText(bubble);
          // Skip if empty AND no link descendants
          if (!text && !bubble.querySelector("a")) continue;
          // Loop prevention: skip if bot's own marker is present
          if (text.includes(opts.marker)) continue;

          opts.onInbound({
            type: "inbound_dm",
            platform: channel,
            thread_url: location.href,
            sender_handle: handle,
            sender_display: display,
            text,
            marker_present: false,
            occurred_at_ms: Date.now(),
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
