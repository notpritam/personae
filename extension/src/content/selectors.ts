// extension/src/content/selectors.ts
// ARIA + structural selector helpers for Meta Business Suite conversation panes.
// Anchored on Appendix A.4 of the phase-6 plan.

export type Channel = "instagram" | "facebook" | "whatsapp";

/** Returns the conversation-root pagelet element for the active channel, or null. */
export function findConversationRoot(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>('[data-pagelet="BizP13NInboxIGDirectDetailView"]') ??
    document.querySelector<HTMLElement>('[data-pagelet="BizP13NInboxMessengerDetailView"]') ??
    document.querySelector<HTMLElement>('[data-pagelet="BizP13NInboxWhatsAppDetailView"]') ??
    null
  );
}

/** Returns the channel for the given root element, or null if unknown. */
export function detectChannel(root: HTMLElement): Channel | null {
  if (root.matches('[data-pagelet="BizP13NInboxIGDirectDetailView"]')) {
    return "instagram";
  }
  if (root.matches('[data-pagelet="BizP13NInboxMessengerDetailView"]')) {
    return "facebook";
  }
  if (root.matches('[data-pagelet="BizP13NInboxWhatsAppDetailView"]')) {
    return "whatsapp";
  }
  return null;
}

/** Returns the message-list region element within the conversation root, or null. */
export function findMessageRegion(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('[role="region"][aria-label*="Message list"]') ?? null;
}

/** Returns all message bubble elements (those with [data-message-id]) in the region. */
export function findMessageBubbles(region: HTMLElement): HTMLElement[] {
  return Array.from(region.querySelectorAll<HTMLElement>("[data-message-id]"));
}

/** Returns the data-message-id if it starts with "mid.$", otherwise null. */
export function getMessageId(bubble: HTMLElement): string | null {
  const id = bubble.getAttribute("data-message-id");
  if (!id || !id.startsWith("mid.$")) return null;
  return id;
}

/**
 * Returns true if the bubble is an outbound message.
 * Walks up to 5 ancestor levels looking for a sibling <div> whose trimmed
 * textContent matches /^(Sent|Delivered|Seen)$/.
 */
export function isOutbound(bubble: HTMLElement): boolean {
  const STATUS_RE = /^(Sent|Delivered|Seen)$/;
  let node: HTMLElement | null = bubble;
  for (let i = 0; i < 5; i++) {
    const parent: HTMLElement | null = node?.parentElement ?? null;
    if (!parent) break;
    const siblings = Array.from(parent.children) as HTMLElement[];
    for (const sibling of siblings) {
      if (sibling === node) continue;
      if (STATUS_RE.test(sibling.textContent?.trim() ?? "")) return true;
      // Also check direct children of the sibling (one level deep)
      for (const child of Array.from(sibling.children) as HTMLElement[]) {
        if (STATUS_RE.test(child.textContent?.trim() ?? "")) return true;
      }
    }
    node = parent;
  }
  return false;
}

/**
 * Returns trimmed visible text from the bubble.
 * - <img alt="emoji"> → replaced with alt text
 * - <a href="..."> → uses link text (not href)
 */
export function extractMessageText(bubble: HTMLElement): string {
  return extractNodeText(bubble).trim();
}

function extractNodeText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? "";
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === "img") {
    const alt = el.getAttribute("alt") ?? "";
    return alt;
  }

  // For other elements, recurse into children
  let text = "";
  for (const child of Array.from(el.childNodes)) {
    text += extractNodeText(child);
  }
  return text;
}

/**
 * Returns the contact display name from the conversation header, or null.
 */
export function readContactDisplay(): string | null {
  const heading = document.querySelector<HTMLElement>(
    '[data-pagelet="BizInboxDetailViewHeaderSectionWrapper"] [role="heading"][aria-level="3"]',
  );
  return heading?.innerText?.trim() ?? heading?.textContent?.trim() ?? null;
}

/**
 * Returns the contact handle. For Business Suite we use the display name as handle
 * since Meta doesn't expose a reliable handle from the DOM.
 */
export function readContactHandle(): string | null {
  return readContactDisplay();
}
