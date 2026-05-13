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
  // Two signals can identify a worker tab:
  //   (a) the URL fragment #personae-claim=<sender> we wrote when spawning,
  //   (b) the SW's per-tab claim map (authoritative — survives router rewrites).
  // Try the hash first since it's synchronous; fall back to the SW query if
  // BS's router stripped the hash before document_idle.
  log.info("content: inbox/all loaded", {
    href: location.href,
    hash: location.hash,
    search: location.search,
  });

  const hashClaimMatch = /(?:^|&|#)personae-claim=([^&]+)/.exec(location.hash || "");
  if (hashClaimMatch && hashClaimMatch[1]) {
    log.info("content: worker tab (hash claim) — starting thread scraper", {
      sender_name: decodeURIComponent(hashClaimMatch[1]),
    });
    startThreadScraper();
  } else {
    chrome.runtime.sendMessage(
      { kind: "claim_sender" },
      (resp: { sender_name?: string | null; is_worker?: boolean } | undefined) => {
        log.info("content: claim_sender response", {
          is_worker: resp?.is_worker === true,
          sender_name: resp?.sender_name ?? null,
        });
        if (resp?.is_worker === true) {
          log.info("content: worker tab (SW-confirmed) — starting thread scraper");
          startThreadScraper();
        } else {
          log.info("content: monitor tab — starting inbox-list scraper");
          startInboxListScraper();
        }
      },
    );
  }
}
