// extension/src/content/inbox-list-scraper.ts
// Monitor-tab scraper for the Business Suite inbox list at /latest/inbox/all*.
// Runs every 30s (first pass after 5s), enumerates visible thread rows in the
// left rail, and pushes a typed inbox_list_snapshot via runtime message to
// the SW which forwards it over WS.
//
// Routing note: Business Suite does not expose a stable selected_item_id in
// the DOM for the row itself, so we use sender_name as the thread_key. The
// SW thread-tab manager keys worker tabs off this same value.

import { log } from "../shared/logger.js";
import type { StatusWidget } from "./status-widget.js";

const FIRST_SCRAPE_DELAY_MS = 5_000;
const SCRAPE_INTERVAL_MS = 30_000;

export interface InboxThreadEntry {
  thread_key: string;
  sender_name: string;
  snippet: string;
  last_activity_ts: string;
  avatar_url?: string;
  unread?: boolean;
}

export interface InboxListSnapshot {
  platform: string;
  scraped_at: string;
  threads: InboxThreadEntry[];
}

export interface InboxListScraperHandle {
  stop: () => void;
  triggerTick: () => void;
}

function extensionContextAlive(): boolean {
  try {
    return typeof chrome !== "undefined" && chrome.runtime?.id !== undefined;
  } catch {
    return false;
  }
}

export function startInboxListScraper(widget?: StatusWidget): InboxListScraperHandle {
  log.info("inbox-list-scraper: started");
  let id: ReturnType<typeof setInterval> | null = null;
  const tick = (): void => {
    if (!extensionContextAlive()) {
      if (id !== null) {
        clearInterval(id);
        id = null;
      }
      log.warn("inbox-list-scraper: extension context invalidated — stopped (reload this tab)");
      return;
    }
    try {
      const snap = scrapeInboxList();
      if (snap === null) {
        log.info("inbox-list-scraper: page not ready, skipping pass");
        return;
      }
      log.info("inbox-list-scraper: snapshot", { threads: snap.threads.length });
      void chrome.runtime.sendMessage({ kind: "inbox_list_snapshot", payload: snap });
      widget?.recordActivity("inbox_list", `${snap.threads.length} threads`);
    } catch (e) {
      log.warn("inbox-list-scraper: pass threw", e);
      widget?.recordError(String(e));
    }
  };
  const first = setTimeout(tick, FIRST_SCRAPE_DELAY_MS);
  id = setInterval(tick, SCRAPE_INTERVAL_MS);
  return {
    stop: (): void => {
      clearTimeout(first);
      if (id !== null) clearInterval(id);
    },
    triggerTick: tick,
  };
}

function text(el: Element | null | undefined): string {
  return el?.textContent?.trim() ?? "";
}

function scrapeInboxList(): InboxListSnapshot | null {
  const rows = Array.from(
    document.querySelectorAll<HTMLElement>('[data-surface*="bizweb_inbox:thread_list/thread_row"]'),
  );
  if (rows.length === 0) return null;

  const threads: InboxThreadEntry[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    try {
      const titleEl = row.querySelector<HTMLElement>('[data-surface*="lib:thread_title"]');
      const sender_name = text(titleEl);
      if (!sender_name) continue;
      if (seen.has(sender_name)) continue;
      seen.add(sender_name);

      const snippetEl = row.querySelector<HTMLElement>(".xr9ek0c");
      const snippet = text(snippetEl);

      // last_activity_ts from <abbr data-utime="<unix>">
      let last_activity_ts = "";
      const abbr = row.querySelector<HTMLElement>("abbr[data-utime]");
      if (abbr) {
        const utime = abbr.getAttribute("data-utime");
        if (utime) {
          const num = parseFloat(utime);
          if (Number.isFinite(num)) {
            last_activity_ts = new Date(num * 1000).toISOString();
          }
        }
      }

      // Avatar — first img.img width=48 inside the row
      let avatar_url: string | undefined;
      const imgs = Array.from(row.querySelectorAll<HTMLImageElement>("img.img"));
      for (const img of imgs) {
        if (img.width === 48 || img.getAttribute("width") === "48") {
          if (img.src) {
            avatar_url = img.src;
            break;
          }
        }
      }
      if (avatar_url === undefined && imgs[0]?.src) avatar_url = imgs[0].src;

      // Unread heuristic — snippet container has class x14d9hfi when unread
      let unread = false;
      if (snippetEl) {
        let node: HTMLElement | null = snippetEl;
        for (let i = 0; i < 4 && node !== null; i++) {
          if (node.classList.contains("x14d9hfi")) {
            unread = true;
            break;
          }
          node = node.parentElement;
        }
      }

      const entry: InboxThreadEntry = {
        thread_key: sender_name,
        sender_name,
        snippet,
        last_activity_ts,
      };
      if (avatar_url !== undefined) entry.avatar_url = avatar_url;
      if (unread) entry.unread = true;
      threads.push(entry);
    } catch (e) {
      log.warn("inbox-list-scraper: row parse failed", e);
    }
  }

  return {
    platform: "instagram",
    scraped_at: new Date().toISOString(),
    threads,
  };
}
