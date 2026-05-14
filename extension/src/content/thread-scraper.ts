// extension/src/content/thread-scraper.ts
// Worker-tab content script. Reads the sender claim (from URL hash or SW),
// clicks the matching thread row in the left rail, waits for the conversation
// detail pane, then every 10s scrolls the message region to the bottom and
// scrapes the last 10 visible messages (with participant header) and pushes
// a typed thread_messages runtime message + a thread_activity_ping to keep
// the SW's idle clock fresh.

import { log } from "../shared/logger.js";
import type { StatusWidget } from "./status-widget.js";

const SCRAPE_INTERVAL_MS = 10_000;
const ROW_POLL_INTERVAL_MS = 500;
const ROW_POLL_TIMEOUT_MS = 30_000;
const DETAIL_POLL_TIMEOUT_MS = 30_000;
const TAIL_LIMIT = 10;

export interface ThreadMessage {
  message_id: string;
  dir: "in" | "out";
  text: string;
  ts_label?: string;
  image_url?: string;
}

export interface ThreadMessagesPayload {
  platform: string;
  scraped_at: string;
  thread_key: string;
  participant_name: string;
  participant_avatar_url?: string;
  messages: ThreadMessage[];
  replace?: boolean;
}

// Top-level so EVERY worker tab installs the listener regardless of whether
// the scraper is currently ticking. The validator can poke even a recently-
// loaded tab and get an immediate answer from scrapeHeader().
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.kind !== "verify_open_thread") return false;
  try {
    const header = scrapeHeader();
    sendResponse({ open_participant_name: header?.participant_name ?? null });
  } catch {
    sendResponse({ open_participant_name: null });
  }
  return true;
});

function readClaimFromHash(): string | null {
  const hash = location.hash || "";
  const m = /(?:^|&|#)personae-claim=([^&]+)/.exec(hash);
  if (!m || !m[1]) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

async function askSwForClaim(): Promise<string | null> {
  try {
    const resp = (await chrome.runtime.sendMessage({ kind: "claim_sender" })) as
      | { sender_name?: string | null }
      | undefined;
    return resp?.sender_name ?? null;
  } catch (err) {
    log.warn("thread-scraper: claim_sender query failed", err);
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function text(el: Element | null | undefined): string {
  return el?.textContent?.trim() ?? "";
}

async function pollForRow(sender_name: string): Promise<HTMLElement | null> {
  const start = Date.now();
  while (Date.now() - start < ROW_POLL_TIMEOUT_MS) {
    const rows = Array.from(
      document.querySelectorAll<HTMLElement>('[data-surface*="bizweb_inbox:thread_list/thread_row"]'),
    );
    for (const row of rows) {
      const titleEl = row.querySelector<HTMLElement>('[data-surface*="lib:thread_title"]');
      if (text(titleEl) === sender_name) return row;
    }
    await sleep(ROW_POLL_INTERVAL_MS);
  }
  return null;
}

async function pollForDetailPane(): Promise<HTMLElement | null> {
  const start = Date.now();
  while (Date.now() - start < DETAIL_POLL_TIMEOUT_MS) {
    const pane = document.querySelector<HTMLElement>('[data-pagelet="BizP13NInboxIGDirectDetailView"]');
    if (pane) return pane;
    await sleep(ROW_POLL_INTERVAL_MS);
  }
  return null;
}

function scrapeHeader(): { participant_name: string; participant_avatar_url?: string } | null {
  const header = document.querySelector<HTMLElement>(
    '[data-pagelet="BizInboxDetailViewHeaderSectionWrapper"]',
  );
  if (!header) return null;
  const heading = header.querySelector<HTMLElement>('[role="heading"][aria-level="3"]');
  const participant_name = text(heading);
  if (!participant_name) return null;

  let participant_avatar_url: string | undefined;
  const imgs = Array.from(header.querySelectorAll<HTMLImageElement>("img.img"));
  for (const img of imgs) {
    if (img.width === 48 || img.getAttribute("width") === "48") {
      if (img.src) {
        participant_avatar_url = img.src;
        break;
      }
    }
  }
  if (participant_avatar_url === undefined && imgs[0]?.src) participant_avatar_url = imgs[0].src;
  return participant_avatar_url !== undefined
    ? { participant_name, participant_avatar_url }
    : { participant_name };
}

function findPrecedingTsLabel(messageEl: HTMLElement, region: HTMLElement): string | undefined {
  // Walk backwards through the message list region looking for an element
  // with class x2b8uid (the timestamp section header). Bail at the region root.
  let node: Element | null = messageEl;
  while (node !== null && node !== region) {
    const sibling: Element | null = node.previousElementSibling;
    if (sibling !== null) {
      // Search this subtree (depth-first, rightmost-first) for an x2b8uid label.
      const labelInTree = sibling.querySelector<HTMLElement>(".x2b8uid");
      if (labelInTree !== null) {
        const span = labelInTree.querySelector<HTMLElement>("span");
        const t = text(span) || text(labelInTree);
        if (t) return t;
      }
      if (sibling.classList.contains("x2b8uid")) {
        const span = sibling.querySelector<HTMLElement>("span");
        const t = text(span) || text(sibling);
        if (t) return t;
      }
      node = sibling;
      continue;
    }
    node = node.parentElement;
  }
  return undefined;
}

// Direction signals (in priority order):
//   1. Row container has class x13a6bvl (right-aligned tail of outbound streak) → "out"
//   2. Row container has class x1nhvcw1 (left-aligned tail of inbound streak) → "in"
//   3. Row has "Sent"/"Delivered"/"Seen"/"Read" status leaf div → "out"
//   4. Row contains an <img alt="..."> with a non-platform alt → "in"
//   5. Geometric fallback: bubble's center sits on the right half of the
//      message region → "out"; left half → "in".
// Class-based bubble checks (xney33w / x3wr0uh) are NOT reliable — Meta reuses
// the same colour classes for both directions in different surface contexts.
// Continuation messages in a streak typically have NEITHER alignment class
// nor an avatar img (Meta only renders those on the tail). For these, the
// per-bubble signal returns null and scrapeMessages does a bidirectional
// inheritance pass — preferring the NEXT detected direction (the streak tail
// is below the continuation bubbles), falling back to previous, then "in".
const PLATFORM_ALTS = new Set(["Instagram", "Facebook", "Messenger", "WhatsApp", ""]);
const STATUS_RE = /^(Sent|Delivered|Seen|Read)(\s.*)?$/;

function findRowContainer(bubble: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = bubble;
  for (let i = 0; i < 10 && node !== null; i++) {
    if (node.classList.contains("xuk3077")) return node;
    node = node.parentElement;
  }
  return null;
}

function detectDirectionByGeometry(bubble: HTMLElement, region: HTMLElement): "in" | "out" | null {
  const rect = bubble.getBoundingClientRect();
  const regionRect = region.getBoundingClientRect();
  if (rect.width < 10 || regionRect.width < 20) return null;
  // If the bubble spans most of the region (≥80%) it isn't speech-bubble
  // aligned — the data-message-id node is a full-width container instead.
  // Skip geometry; rely on other signals.
  if (rect.width / regionRect.width >= 0.8) return null;
  const bubbleMid = (rect.left + rect.right) / 2;
  const regionMid = (regionRect.left + regionRect.right) / 2;
  return bubbleMid > regionMid ? "out" : "in";
}

function detectDirection(bubble: HTMLElement, region: HTMLElement): "in" | "out" | null {
  const row = findRowContainer(bubble);
  if (row !== null) {
    // Signal 1 + 2: alignment class on row
    if (row.classList.contains("x13a6bvl")) return "out";
    if (row.classList.contains("x1nhvcw1")) return "in";

    // Signal 3: status text in a small leaf div → outbound
    const divs = row.querySelectorAll<HTMLElement>("div");
    for (const div of divs) {
      if (div.children.length > 0) continue; // leaf only
      const t = div.textContent?.trim() ?? "";
      if (t.length > 0 && t.length < 30 && STATUS_RE.test(t)) return "out";
    }

    // Signal 4: participant avatar in the row → inbound
    const imgs = row.querySelectorAll<HTMLImageElement>("img.img");
    for (const img of imgs) {
      const alt = img.getAttribute("alt") ?? "";
      if (alt.length > 0 && !PLATFORM_ALTS.has(alt)) return "in";
    }
  }

  // Signal 5: geometric — speech bubbles align left vs right
  return detectDirectionByGeometry(bubble, region);
}

// Scrolling the message region by setting `scrollTop` on the element matched
// by [role="region"][aria-label*="Message list"] is unreliable on Business
// Suite — the actual overflow container is often an inner virtualised wrapper,
// so direct scrollTop assignment is a no-op. Anchoring on the first/last
// rendered bubble and calling scrollIntoView lets the browser walk up the
// ancestor chain and scroll the correct element. Falls back to scrollTop
// when the region has no bubbles yet.
export async function scrollRegionToBottom(region: HTMLElement): Promise<void> {
  const bubbles = region.querySelectorAll<HTMLElement>("[data-message-id]");
  const last = bubbles[bubbles.length - 1];
  if (last !== undefined) {
    last.scrollIntoView({ block: "end", behavior: "auto" });
  } else {
    region.scrollTop = region.scrollHeight;
  }
  await sleep(400);
}

export async function scrollRegionToTop(region: HTMLElement): Promise<void> {
  const first = region.querySelector<HTMLElement>("[data-message-id]");
  if (first !== null) {
    first.scrollIntoView({ block: "start", behavior: "auto" });
  } else {
    region.scrollTop = 0;
  }
}

// Pulls the bubble's embedded image src (photo / reel share thumbnail / sticker
// / generic attachment). Skips small icons (≤40px), the avatar (alt matches
// the sender), platform ribbons (alt="Instagram"), and emoji glyphs
// (emoji.php paths). Returns the largest matching image's src or undefined.
//
// Stickers are NOT <img> tags — Meta renders them as
//   <div role="img" aria-label="…sticker" style="background-image: url(...)">
// so we also scan role="img" divs with a background-image URL.
function extractImageUrl(bubble: HTMLElement): string | undefined {
  let best: { src: string; area: number } | null = null;

  const imgs = Array.from(bubble.querySelectorAll<HTMLImageElement>("img"));
  for (const img of imgs) {
    const src = img.src;
    if (!src) continue;
    if (src.includes("/emoji.php/")) continue; // inline emoji glyphs
    if (src.startsWith("data:")) continue;
    const alt = img.getAttribute("alt") ?? "";
    if (alt.length > 0 && !PLATFORM_ALTS.has(alt)) continue; // sender/contact avatar
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    const area = w * h;
    if (w > 0 && w <= 40 && h <= 40) continue; // small icons / platform ribbons
    if (best === null || area > best.area) best = { src, area };
  }

  const bgNodes = Array.from(bubble.querySelectorAll<HTMLElement>('[role="img"]'));
  for (const node of bgNodes) {
    const bg = node.style.backgroundImage || "";
    const m = /url\(["']?([^"')]+)["']?\)/.exec(bg);
    if (!m || !m[1]) continue;
    const src = m[1];
    if (src.startsWith("data:")) continue;
    if (src.includes("/emoji.php/")) continue;
    const w = parseInt(node.style.width || "", 10) || 0;
    const h = parseInt(node.style.height || "", 10) || 0;
    if (w > 0 && w <= 40 && h <= 40) continue;
    const area = (w || 150) * (h || 150);
    if (best === null || area > best.area) best = { src, area };
  }

  return best?.src;
}

// Pull the sticker / role="img" aria-label so the message text isn't blank
// for sticker-only bubbles. Returns the largest sticker's label.
function extractStickerLabel(bubble: HTMLElement): string | undefined {
  let best: { label: string; area: number } | null = null;
  const bgNodes = Array.from(bubble.querySelectorAll<HTMLElement>('[role="img"]'));
  for (const node of bgNodes) {
    const bg = node.style.backgroundImage || "";
    if (!bg.includes("url(")) continue;
    const label = node.getAttribute("aria-label");
    if (!label) continue;
    const w = parseInt(node.style.width || "", 10) || 0;
    const h = parseInt(node.style.height || "", 10) || 0;
    if (w > 0 && w <= 40 && h <= 40) continue;
    const area = (w || 150) * (h || 150);
    if (best === null || area > best.area) best = { label, area };
  }
  return best?.label;
}

export interface ScrapeOptions {
  tail_limit?: number | null;
}

export function scrapeMessages(region: HTMLElement, options?: ScrapeOptions): ThreadMessage[] {
  const tail = options?.tail_limit === undefined ? TAIL_LIMIT : options.tail_limit;
  const nodes = Array.from(region.querySelectorAll<HTMLElement>("[data-message-id]")).filter(
    (n) => n.getAttribute("data-message-id") !== null,
  );

  // Pass 1: per-bubble detection (null when no signal fires).
  const dirs: Array<"in" | "out" | null> = nodes.map((n) => detectDirection(n, region));

  // Pass 2: bidirectional inheritance. Continuation bubbles in a streak share
  // direction with the streak tail (which sits BELOW them and carries the
  // alignment class / avatar img). Prefer next, fall back to previous, then
  // default to "in".
  for (let i = 0; i < dirs.length; i++) {
    if (dirs[i] !== null) continue;
    let inherited: "in" | "out" | null = null;
    for (let j = i + 1; j < dirs.length; j++) {
      const d = dirs[j];
      if (d !== null && d !== undefined) {
        inherited = d;
        break;
      }
    }
    if (inherited === null) {
      for (let j = i - 1; j >= 0; j--) {
        const d = dirs[j];
        if (d !== null && d !== undefined) {
          inherited = d;
          break;
        }
      }
    }
    dirs[i] = inherited ?? "in";
  }

  const messages: ThreadMessage[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    const message_id = node.getAttribute("data-message-id")!;
    let txt = text(node);
    const ts_label = findPrecedingTsLabel(node, region);
    const image_url = extractImageUrl(node);
    if (txt.length === 0) {
      const stickerLabel = extractStickerLabel(node);
      if (stickerLabel !== undefined) txt = `[sticker: ${stickerLabel}]`;
    }
    const entry: ThreadMessage = { message_id, dir: dirs[i]!, text: txt };
    if (ts_label !== undefined) entry.ts_label = ts_label;
    if (image_url !== undefined) entry.image_url = image_url;
    messages.push(entry);
  }
  if (tail === null) return messages;
  return messages.slice(-tail);
}

export { scrapeHeader };

export interface ThreadScraperHandle {
  stop: () => void;
  /** Run an immediate tick (skips the 10s wait). Safe to call before the
   * detail pane has mounted — it'll be a no-op until then. */
  triggerTick: () => void;
}

// Same as the version in business-suite.ts — duplicated here so a tab that
// orphaned its content script can self-cancel without importing from a
// neighbouring module (every file is independently invalidated).
function extensionContextAlive(): boolean {
  try {
    return typeof chrome !== "undefined" && chrome.runtime?.id !== undefined;
  } catch {
    return false;
  }
}

export function startThreadScraper(widget?: StatusWidget): ThreadScraperHandle {
  log.info("thread-scraper: started");
  let interval: ReturnType<typeof setInterval> | null = null;
  let cancelled = false;
  let tickRef: (() => Promise<void>) | null = null;
  // A tick can stall up to 30s on pollForRow when BS is slow to render the
  // thread list; the 10s interval would fire another tick on top. Guard
  // against overlapping scrapes of the same DOM.
  let tickInFlight = false;

  (async (): Promise<void> => {
    let sender_name = readClaimFromHash();
    if (!sender_name) sender_name = await askSwForClaim();
    if (!sender_name) {
      log.warn("thread-scraper: no sender claim available, bailing");
      return;
    }
    log.info("thread-scraper: claim resolved", { sender_name });

    const row = await pollForRow(sender_name);
    if (cancelled) return;
    if (!row) {
      log.warn("thread-scraper: could not find row within timeout", { sender_name });
      return;
    }
    log.info("thread-scraper: clicking row", { sender_name });
    widget?.recordActivity("row_click", sender_name);
    row.click();

    const pane = await pollForDetailPane();
    if (cancelled) return;
    if (!pane) {
      log.warn("thread-scraper: detail pane never mounted", { sender_name });
      widget?.recordError("detail pane never mounted");
      return;
    }
    log.info("thread-scraper: detail pane ready", { sender_name });
    widget?.recordActivity("detail_ready", sender_name);

    const tick = async (): Promise<void> => {
      // Bail silently if the SW is gone — the tab needs to be reloaded by
      // the operator. Without this, we spam the console every 10s with
      // "Extension context invalidated" until the tab is closed.
      if (!extensionContextAlive()) {
        if (interval !== null) {
          clearInterval(interval);
          interval = null;
        }
        cancelled = true;
        log.warn("thread-scraper: extension context invalidated — stopped (reload this tab)");
        return;
      }
      if (tickInFlight) {
        log.info("thread-scraper: skipping tick — previous still running");
        return;
      }
      tickInFlight = true;
      try {
        const regionForScroll = document.querySelector<HTMLElement>(
          '[role="region"][aria-label*="Message list"]',
        );
        if (regionForScroll !== null) await scrollRegionToBottom(regionForScroll);
        const header = scrapeHeader();
        if (header === null) {
          log.info("thread-scraper: header not yet ready");
          return;
        }
        // Cross-thread guard: if the open conversation's participant_name
        // doesn't match the sender_name this worker tab was claimed for,
        // BS is still showing a different thread (e.g. click hasn't landed,
        // or the user navigated). Skip — DO NOT push messages under the
        // wrong thread_key.
        const openParticipant = header.participant_name.trim();
        if (openParticipant.toLowerCase() !== sender_name.trim().toLowerCase()) {
          log.warn("thread-scraper: open thread doesn't match claim — skipping pass", {
            claimed: sender_name,
            open: openParticipant,
          });
          widget?.recordError(`open=${openParticipant} ≠ claim=${sender_name}`);
          return;
        }

        const region = document.querySelector<HTMLElement>('[role="region"][aria-label*="Message list"]');
        if (!region) {
          log.info("thread-scraper: message list region not yet ready");
          return;
        }
        const messages = scrapeMessages(region);
        const payload: ThreadMessagesPayload = {
          platform: "instagram",
          scraped_at: new Date().toISOString(),
          thread_key: sender_name,
          participant_name: header.participant_name,
          messages,
        };
        if (header.participant_avatar_url !== undefined) {
          payload.participant_avatar_url = header.participant_avatar_url;
        }
        log.info("thread-scraper: pushing thread_messages", {
          sender_name,
          messages: messages.length,
        });
        void chrome.runtime.sendMessage({ kind: "thread_messages", payload });
        void chrome.runtime.sendMessage({ kind: "thread_activity_ping", payload: { sender_name } });
        widget?.recordActivity("thread_messages", `${messages.length} msgs · ${sender_name}`);
      } catch (e) {
        log.warn("thread-scraper: pass threw", e);
        widget?.recordError(String(e));
      } finally {
        tickInFlight = false;
      }
    };

    tickRef = tick;
    // first pass shortly after detail pane mounts, then on interval
    void tick();
    interval = setInterval(() => {
      void tick();
    }, SCRAPE_INTERVAL_MS);
  })().catch((err) => log.warn("thread-scraper: bootstrap failed", err));

  return {
    stop: (): void => {
      cancelled = true;
      if (interval !== null) clearInterval(interval);
    },
    triggerTick: (): void => {
      if (tickRef !== null) void tickRef();
    },
  };
}
