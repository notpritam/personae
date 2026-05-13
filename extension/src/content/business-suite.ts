// extension/src/content/business-suite.ts
// Content script for Meta Business Suite. Tasks 6 (DOM observer) and 8 (DOM injector) fill in the real logic.

console.warn("[personae] business-suite content script loaded");

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg?.kind === "outbound_reply") {
    console.warn("[personae] outbound_reply received (no-op until Task 8)", msg.payload);
    sendResponse({ ok: false, error: "injector not implemented (Task 8)" });
    return true;
  }
  return false;
});
