// extension/src/content/business-suite.ts
// Minimal content script — keepalive + page-specific scrapers + status widget.

import { log } from "../shared/logger.js";
import { startHomeScraper } from "./home-scraper.js";
import { startInboxListScraper } from "./inbox-list-scraper.js";
import { startThreadScraper } from "./thread-scraper.js";
import { mountStatusWidget } from "./status-widget.js";

const KEEPALIVE_PORT = "personae-keepalive";

function openKeepalive(): void {
  try {
    const port = chrome.runtime.connect({ name: KEEPALIVE_PORT });
    log.info("content: keepalive port opened", { href: location.href });
    port.onDisconnect.addListener(() => {
      log.warn("content: keepalive port disconnected — reconnecting in 500ms");
      setTimeout(openKeepalive, 500);
    });
  } catch (e) {
    log.warn("content: keepalive connect failed", e);
    setTimeout(openKeepalive, 1500);
  }
}

openKeepalive();

const widget = mountStatusWidget();

if (location.pathname.startsWith("/latest/home")) {
  log.info("content: starting home scraper");
  widget.setRole("home", "scraping every 60s");
  startHomeScraper(widget);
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
    widget.setRole("worker", sender_name);
    startThreadScraper(widget);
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
          widget.setRole("worker", sender_name);
          startThreadScraper(widget);
        } else {
          log.info("content: monitor tab — starting inbox-list scraper");
          widget.setRole("monitor", "scraping every 30s");
          startInboxListScraper(widget);
        }
      },
    );
  }
}
