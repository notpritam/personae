// extension/src/background/inbox-tab.ts
// Ensures a pinned, background Business Suite inbox tab is always available
// while the extension is paired. Reopens if closed.

const INBOX_URL = "https://business.facebook.com/latest/inbox/instagram_direct";
const URL_PATTERN = "https://business.facebook.com/latest/inbox/*";
const REOPEN_DEBOUNCE_MS = 5000;

let trackedTabId: number | null = null;
let reopenTimer: ReturnType<typeof setTimeout> | null = null;
let supervisorActive = false;
let listenersInstalled = false;

export async function ensureInboxTab(): Promise<number | null> {
  try {
    const existing = await chrome.tabs.query({ url: URL_PATTERN });
    const first: chrome.tabs.Tab | undefined = existing[0];
    if (first && typeof first.id === "number") {
      trackedTabId = first.id;
      console.log("[personae] inbox-tab: tracking existing tab", trackedTabId);
      return trackedTabId;
    }
    const created = await chrome.tabs.create({
      url: INBOX_URL,
      pinned: true,
      active: false,
    });
    trackedTabId = typeof created.id === "number" ? created.id : null;
    console.log("[personae] inbox-tab: created tab", trackedTabId);
    return trackedTabId;
  } catch (err) {
    console.warn("[personae] inbox-tab: ensure failed", err);
    return null;
  }
}

function scheduleReopen(): void {
  if (!supervisorActive) return;
  if (reopenTimer) {
    clearTimeout(reopenTimer);
    reopenTimer = null;
  }
  reopenTimer = setTimeout(() => {
    reopenTimer = null;
    void ensureInboxTab();
  }, REOPEN_DEBOUNCE_MS);
}

function handleRemoved(tabId: number): void {
  if (tabId !== trackedTabId) return;
  console.log("[personae] inbox-tab: tracked tab closed, scheduling reopen");
  trackedTabId = null;
  scheduleReopen();
}

function handleStartup(): void {
  void ensureInboxTab();
}

export function startInboxTabSupervisor(): void {
  supervisorActive = true;
  if (!listenersInstalled) {
    chrome.tabs.onRemoved.addListener(handleRemoved);
    chrome.runtime.onStartup.addListener(handleStartup);
    chrome.runtime.onInstalled.addListener(handleStartup);
    listenersInstalled = true;
  }
  void ensureInboxTab();
}

export function stopInboxTabSupervisor(): void {
  supervisorActive = false;
  if (reopenTimer) {
    clearTimeout(reopenTimer);
    reopenTimer = null;
  }
}
