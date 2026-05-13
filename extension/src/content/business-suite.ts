// extension/src/content/business-suite.ts
// Minimal content script — keepalive + page-specific scrapers + status widget.

import { log } from "../shared/logger.js";
import { startHomeScraper } from "./home-scraper.js";
import { startInboxListScraper, type InboxListScraperHandle } from "./inbox-list-scraper.js";
import { startThreadScraper, type ThreadScraperHandle } from "./thread-scraper.js";
import { installChatValidator } from "./chat-validator.js";
import { installDmSender } from "./dm-sender.js";
import { startCommentsMonitor } from "./comments-monitor.js";
import { installCommentSender } from "./comment-sender.js";
import { mountStatusWidget } from "./status-widget.js";

function bootWorker(widget: ReturnType<typeof mountStatusWidget>, sender_name: string): void {
  widget.setRole("worker", sender_name);
  const handle: ThreadScraperHandle = startThreadScraper(widget);
  installChatValidator();
  installDmSender();
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.kind !== "refresh_now") return false;
    log.info("content: refresh_now received — triggering immediate tick");
    handle.triggerTick();
    sendResponse({ ok: true });
    return true;
  });
}

const KEEPALIVE_PORT = "personae-keepalive";

// True when the content script can still talk to its SW. When the extension
// is reloaded/upgraded, old content scripts in already-open tabs are
// orphaned — chrome.runtime.id becomes undefined and EVERY chrome.* call
// throws "Extension context invalidated". Without this guard we'd spam the
// console and burn CPU retrying every 500ms forever.
function extensionContextAlive(): boolean {
  try {
    return typeof chrome !== "undefined" && chrome.runtime?.id !== undefined;
  } catch {
    return false;
  }
}

let keepaliveAbandoned = false;

function openKeepalive(): void {
  if (keepaliveAbandoned) return;
  if (!extensionContextAlive()) {
    log.warn("content: extension context invalidated — keepalive stopped (reload this tab)");
    keepaliveAbandoned = true;
    return;
  }
  try {
    const port = chrome.runtime.connect({ name: KEEPALIVE_PORT });
    log.info("content: keepalive port opened", { href: location.href });
    port.onDisconnect.addListener(() => {
      if (!extensionContextAlive()) {
        log.warn("content: keepalive disconnected + context gone — stopped (reload this tab)");
        keepaliveAbandoned = true;
        return;
      }
      log.warn("content: keepalive port disconnected — reconnecting in 500ms");
      setTimeout(openKeepalive, 500);
    });
  } catch (e) {
    if (!extensionContextAlive()) {
      log.warn("content: keepalive failed + context gone — stopped (reload this tab)");
      keepaliveAbandoned = true;
      return;
    }
    log.warn("content: keepalive connect failed", e);
    setTimeout(openKeepalive, 1500);
  }
}

export { extensionContextAlive };

openKeepalive();

const widget = mountStatusWidget();

if (location.pathname.startsWith("/latest/home")) {
  log.info("content: starting home scraper");
  widget.setRole("home", "scraping every 60s");
  startHomeScraper(widget);
}

// Comments inbox: distinct URL from /latest/inbox/all. Crawls the post list
// rail every 30min and pushes instagram_posts_snapshot. P1 — no per-post
// comment scraping yet; that's P2.
if (
  location.pathname.startsWith("/latest/inbox/instagram") &&
  location.pathname.indexOf("/inbox/instagram_direct") === -1
) {
  log.info("content: comments inbox loaded", { href: location.href });
  startCommentsMonitor(widget);
  installCommentSender();
}

if (location.pathname.startsWith("/latest/inbox/all")) {
  log.info("content: inbox/all loaded", {
    href: location.href,
    hash: location.hash,
    search: location.search,
  });

  const hashClaimMatch = /(?:^|&|#)personae-claim=([^&]+)/.exec(location.hash || "");
  if (hashClaimMatch && hashClaimMatch[1]) {
    const sender_name = decodeURIComponent(hashClaimMatch[1]);
    log.info("content: worker tab (hash claim) — starting thread scraper", { sender_name });
    bootWorker(widget, sender_name);
  } else {
    chrome.runtime.sendMessage(
      { kind: "claim_sender" },
      (resp: { sender_name?: string | null; is_worker?: boolean } | undefined) => {
        log.info("content: claim_sender response", {
          is_worker: resp?.is_worker === true,
          sender_name: resp?.sender_name ?? null,
        });
        if (resp?.is_worker === true) {
          const sender_name = resp.sender_name ?? "(unknown)";
          log.info("content: worker tab (SW-confirmed) — starting thread scraper");
          bootWorker(widget, sender_name);
        } else {
          log.info("content: monitor tab — starting inbox-list scraper");
          widget.setRole("monitor", "scraping every 30s");
          const monitor: InboxListScraperHandle = startInboxListScraper(widget);
          chrome.runtime.onMessage.addListener((m, _s, sendResponse) => {
            if (m?.kind !== "refresh_now") return false;
            log.info("content: refresh_now (monitor) — triggering inbox-list tick");
            monitor.triggerTick();
            sendResponse({ ok: true });
            return true;
          });
        }
      },
    );
  }
}
