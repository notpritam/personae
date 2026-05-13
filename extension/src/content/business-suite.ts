// extension/src/content/business-suite.ts
// Content script for Meta Business Suite. Observes DM bubbles and forwards inbound to the service worker.
// Outbound injection handled by dom-injector (Task 8).

import { startObserver } from "./dom-observer.js";
import { injectAndSend } from "./dom-injector.js";
// Reactive mode (Phase 6): the in-place rotation crawler is disabled — the
// monitor tab now stays on the inbox list view and the thread-list observer
// fires per-thread worker tabs instead. auto-crawler / control-widget intentionally
// not imported here; flip the import back + restore the startCrawler() call below
// to revert to active rotation if needed.
import { startThreadListObserver } from "./thread-list-observer.js";
import { log } from "../shared/logger.js";

log.info("content: business-suite.ts loaded", { href: location.href });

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
  const before = stop !== null;
  tryStart();
  if (stop && !before) {
    log.info("content: dom-observer attached", { href: location.href });
    clearInterval(poll);
  }
}, 500);
setTimeout(() => {
  if (!stop) log.warn("content: dom-observer never attached within 30s", { href: location.href });
  clearInterval(poll);
}, 30_000);

// REACTIVE: thread-list observer that emits per-thread activity events. Only
// runs on the monitor tab — worker tabs (spawned by the service worker) skip
// this so we don't get an infinite spawn loop. Gating is done by asking the
// service worker via the `is_worker_tab` runtime message.
chrome.runtime.sendMessage({ kind: "is_worker_tab" }, (resp: { worker: boolean } | undefined) => {
  log.info("content: role", { worker: resp?.worker === true });
  if (resp?.worker) return;
  startThreadListObserver({
    onActivity: (activity) => {
      void chrome.runtime.sendMessage({ kind: "new_activity", payload: activity });
    },
  });
});

// Re-bind on SPA navigation between threads.
let lastHref = location.href;
new MutationObserver(() => {
  if (location.href !== lastHref) {
    lastHref = location.href;
    log.info("content: spa-route change", { href: lastHref });
    stop?.();
    stop = null;
    tryStart();
  }
}).observe(document.body, { childList: true, subtree: true });

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg?.kind === "outbound_reply") {
    void (async (): Promise<void> => {
      const payload = msg.payload as { text: string; marker: string };
      log.info("content: outbound_reply received", { length: payload.text.length });
      const r = await injectAndSend(payload.text + payload.marker);
      log.info("content: outbound_reply inject result", { ok: r.ok, error: r.error });
      sendResponse(r);
    })();
    return true; // keep channel open for async response
  }
  return false;
});
