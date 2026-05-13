// extension/src/content/business-suite.ts
// Content script for Meta Business Suite. Observes DM bubbles and forwards inbound to the service worker.
// Outbound injection handled by dom-injector (Task 8).

import { startObserver } from "./dom-observer.js";
import { injectAndSend } from "./dom-injector.js";
import { startCrawler } from "./auto-crawler.js";
import { mountControlWidget } from "./control-widget.js";

const MARKER = "​"; // zero-width space

let stop: (() => void) | null = null;

function tryStart(): void {
  if (stop) return;
  stop = startObserver({
    marker: MARKER,
    onInbound: (m) => {
      void chrome.runtime.sendMessage({ kind: "inbound_dm", payload: m });
    },
  });
}

// BS is a SPA — the conversation pane mounts after route change. Poll up to 30s.
const poll = setInterval(() => {
  tryStart();
  if (stop) clearInterval(poll);
}, 500);
setTimeout(() => clearInterval(poll), 30_000);

// Active crawler: rotate through threads to surface new messages. URL-agnostic
// — survives SPA navigation. Pause/resume via the floating control widget.
const crawler = startCrawler();
mountControlWidget(crawler);

// Re-bind on SPA navigation between threads.
let lastHref = location.href;
new MutationObserver(() => {
  if (location.href !== lastHref) {
    lastHref = location.href;
    stop?.();
    stop = null;
    tryStart();
  }
}).observe(document.body, { childList: true, subtree: true });

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg?.kind === "outbound_reply") {
    void (async (): Promise<void> => {
      const payload = msg.payload as { text: string; marker: string };
      const r = await injectAndSend(payload.text + payload.marker);
      sendResponse(r);
    })();
    return true; // keep channel open for async response
  }
  return false;
});
