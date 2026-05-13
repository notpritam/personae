// extension/src/content/business-suite.ts
// Content script for Meta Business Suite. Observes DM bubbles and forwards inbound to the service worker.
// Outbound injection lands in Task 8.

import { startObserver } from "./dom-observer.js";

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
    console.warn("[personae] outbound_reply received (no-op until Task 8)", msg.payload);
    sendResponse({ ok: false, error: "injector not implemented (Task 8)" });
    return true;
  }
  return false;
});
