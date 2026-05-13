// extension/src/content/business-suite.ts
// Minimal content script for Meta Business Suite tabs. Currently does ONE thing:
// holds a long-lived chrome.runtime.connect port so the MV3 service worker
// stays alive while at least one Business Suite tab is open. All scraping /
// observer / injector logic was stripped pending rebuild.

import { log } from "../shared/logger.js";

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
