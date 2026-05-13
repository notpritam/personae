// extension/src/content/business-suite.ts
// Minimal content script — keepalive + page-specific scrapers. Inbox pages
// currently just hold the keepalive port; home pages additionally run the
// periodic home-scraper.

import { log } from "../shared/logger.js";
import { startHomeScraper } from "./home-scraper.js";
import { startInboxListScraper } from "./inbox-list-scraper.js";
import { startThreadScraper } from "./thread-scraper.js";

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

if (location.pathname.startsWith("/latest/home")) {
  log.info("content: starting home scraper");
  startHomeScraper();
}

if (location.pathname.startsWith("/latest/inbox/all")) {
  const hasClaim = /(?:^|&|#)personae-claim=/.test(location.hash || "");
  if (hasClaim) {
    log.info("content: worker tab detected (claim hash present) — starting thread scraper");
    startThreadScraper();
  } else {
    log.info("content: monitor tab — starting inbox-list scraper");
    startInboxListScraper();
  }
}
