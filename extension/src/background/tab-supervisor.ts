// extension/src/background/tab-supervisor.ts
// Ensures TWO pinned background Business Suite tabs are always available
// while the extension is paired: the inbox (for DM monitoring) and the
// home page (for future insights extraction). Reopens if closed; bounces
// each back to its canonical URL on drift.

import { log } from "../shared/logger.js";

interface TrackedTab {
  key: "inbox" | "home";
  url: string;
  pathPrefix: string;
  id: number | null;
}

const tracked: Record<"inbox" | "home", TrackedTab> = {
  inbox: {
    key: "inbox",
    url: "https://business.facebook.com/latest/inbox/instagram_direct",
    pathPrefix: "/latest/inbox/instagram_direct",
    id: null,
  },
  home: {
    key: "home",
    url: "https://business.facebook.com/latest/home",
    pathPrefix: "/latest/home",
    id: null,
  },
};

const URL_PATTERN_BS = "https://business.facebook.com/latest/*";
const REOPEN_DEBOUNCE_MS = 5000;

const reopenTimers: Record<"inbox" | "home", ReturnType<typeof setTimeout> | null> = {
  inbox: null,
  home: null,
};

let supervisorActive = false;
let listenersInstalled = false;

async function ensureOne(t: TrackedTab): Promise<number | null> {
  // 1) If we have a tracked id and it's still alive, keep it.
  // 2) Otherwise, query for an existing tab whose URL matches our prefix.
  //    Adopt it.
  // 3) Otherwise, create a new pinned background tab.
  try {
    // Cheap is-alive check
    if (t.id !== null) {
      try {
        const existing = await chrome.tabs.get(t.id);
        if (existing && existing.url && new URL(existing.url).pathname.startsWith(t.pathPrefix)) {
          return t.id;
        }
      } catch {
        t.id = null; // stale
      }
    }
    const matches = await chrome.tabs.query({ url: URL_PATTERN_BS });
    const adopt = matches.find((tab) => {
      if (!tab.url || typeof tab.id !== "number") return false;
      try {
        return new URL(tab.url).pathname.startsWith(t.pathPrefix);
      } catch {
        return false;
      }
    });
    if (adopt && typeof adopt.id === "number") {
      t.id = adopt.id;
      log.info("tab-supervisor: adopted existing", { key: t.key, tabId: t.id });
      return t.id;
    }
    const created = await chrome.tabs.create({ url: t.url, pinned: true, active: false });
    t.id = typeof created.id === "number" ? created.id : null;
    log.info("tab-supervisor: created", { key: t.key, tabId: t.id });
    return t.id;
  } catch (err) {
    log.warn("tab-supervisor: ensure failed", { key: t.key, err: String(err) });
    return null;
  }
}

export async function ensureAllTabs(): Promise<void> {
  await Promise.all([ensureOne(tracked.inbox), ensureOne(tracked.home)]);
}

export function getInboxTabId(): number | null {
  return tracked.inbox.id;
}

export function getHomeTabId(): number | null {
  return tracked.home.id;
}

export function isSupervisedTab(tabId: number): boolean {
  return tabId === tracked.inbox.id || tabId === tracked.home.id;
}

function scheduleReopen(key: "inbox" | "home"): void {
  if (!supervisorActive) return;
  const existing = reopenTimers[key];
  if (existing) clearTimeout(existing);
  reopenTimers[key] = setTimeout(() => {
    reopenTimers[key] = null;
    void ensureOne(tracked[key]);
  }, REOPEN_DEBOUNCE_MS);
}

function handleRemoved(tabId: number): void {
  for (const key of ["inbox", "home"] as const) {
    if (tracked[key].id === tabId) {
      log.info("tab-supervisor: tracked tab closed", { key, tabId });
      tracked[key].id = null;
      scheduleReopen(key);
    }
  }
}

function handleUpdated(tabId: number, changeInfo: chrome.tabs.TabChangeInfo, _tab: chrome.tabs.Tab): void {
  if (!supervisorActive) return;
  if (typeof changeInfo.url !== "string") return;
  for (const key of ["inbox", "home"] as const) {
    const t = tracked[key];
    if (tabId !== t.id) continue;
    let url: URL;
    try {
      url = new URL(changeInfo.url);
    } catch {
      return;
    }
    const drifted = !url.hostname.endsWith("business.facebook.com") || !url.pathname.startsWith(t.pathPrefix);
    if (!drifted) return;
    log.info("tab-supervisor: drift, bouncing back", { key, url: changeInfo.url });
    void chrome.tabs.update(tabId, { url: t.url }).catch((e: unknown) => {
      log.warn("tab-supervisor: bounce failed", { key, err: String(e) });
    });
    return;
  }
}

function handleStartup(): void {
  log.info("tab-supervisor: runtime startup");
  void ensureAllTabs();
}

export function startTabSupervisor(): void {
  supervisorActive = true;
  if (!listenersInstalled) {
    chrome.tabs.onRemoved.addListener(handleRemoved);
    chrome.tabs.onUpdated.addListener(handleUpdated);
    chrome.runtime.onStartup.addListener(handleStartup);
    chrome.runtime.onInstalled.addListener(handleStartup);
    listenersInstalled = true;
    log.info("tab-supervisor: listeners installed");
  }
  void ensureAllTabs();
}
