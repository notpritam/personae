// extension/src/background/services/tab-supervisor.ts
// Keeps the three main Business Suite tabs alive — home, inbox/all, and
// inbox/instagram (comments). Two alarms drive the lifecycle:
//
//   • ENSURE alarm (60s): for each of the three target URLs, check whether
//     a tab is already open at that path prefix; if not, open one. This
//     means closing a main tab manually brings it right back, and the
//     extension recovers from BS redirecting away (e.g. session expiry
//     bouncing to login + a later auth → back to inbox).
//
//   • RELOAD alarm (interval read from chrome.storage on every fire):
//     chrome.tabs.reload() each of the three tabs. This refreshes the SPA
//     so stale Lexical state, expired GraphQL caches, and zombie scrapers
//     can recover without operator intervention. Default 10 min;
//     controllable from the popup (key personae:main_tab_reload_minutes).
//
// When a reload interval is set to 0, the periodic reload is disabled but
// the ensure pass continues. The popup exposes a "Reload now" button that
// pokes the SW directly so the operator can force a refresh anytime.

import { log } from "../../shared/logger.js";

const HOME_URL =
  "https://business.facebook.com/latest/home?nav_ref=bm_home_redirect&business_id=2345105089329389&asset_id=1073328389201381";
const INBOX_URL =
  "https://business.facebook.com/latest/inbox/all/?business_id=2345105089329389&asset_id=1073328389201381";
const COMMENTS_URL =
  "https://business.facebook.com/latest/inbox/instagram?asset_id=1073328389201381&business_id=2345105089329389";

const HOME_PATH_PREFIX = "/latest/home";
const INBOX_PATH_PREFIX = "/latest/inbox/all";
// /latest/inbox/instagram_direct is the DMs channel; we want the bare
// comments URL prefix only.
const COMMENTS_PATH_PREFIX = "/latest/inbox/instagram";
const COMMENTS_DIRECT_PATH_PREFIX = "/latest/inbox/instagram_direct";
const URL_PATTERN_BS = "https://business.facebook.com/latest/*";

const ENSURE_ALARM_MIN = 1; // 60s — cheap chrome.tabs.query
const RELOAD_ALARM_MIN = 1; // alarm fires every 60s; handler decides whether to actually reload based on the user-controlled interval.
const DEFAULT_RELOAD_MINUTES = 10;
const RELOAD_INTERVAL_STORAGE_KEY = "personae:main_tab_reload_minutes";
const LAST_RELOAD_AT_STORAGE_KEY = "personae:main_tabs_last_reload_at";

export const TAB_ENSURE_ALARM = "personae-main-tabs-ensure";
export const TAB_RELOAD_ALARM = "personae-main-tabs-reload";

interface MainTabDef {
  label: "home" | "inbox" | "comments";
  url: string;
  prefix: string;
  excludePrefix?: string;
  // Skip tabs whose URL fragment contains this string. Used to keep worker
  // tabs (which carry `#personae-claim=…`) from being treated as the inbox
  // monitor — otherwise the supervisor would (a) never open a real monitor
  // when workers exist, and (b) reload every worker tab on the reload
  // interval, destroying any in-flight composer state mid-send.
  excludeHashFragment?: string;
}

const MAIN_TABS: MainTabDef[] = [
  { label: "home", url: HOME_URL, prefix: HOME_PATH_PREFIX },
  {
    label: "inbox",
    url: INBOX_URL,
    prefix: INBOX_PATH_PREFIX,
    excludeHashFragment: "personae-claim=",
  },
  {
    label: "comments",
    url: COMMENTS_URL,
    prefix: COMMENTS_PATH_PREFIX,
    excludePrefix: COMMENTS_DIRECT_PATH_PREFIX,
  },
];

interface MatchedTab {
  tabId: number;
  url: string;
}

async function findMatchingTabs(def: MainTabDef): Promise<MatchedTab[]> {
  try {
    const tabs = await chrome.tabs.query({ url: URL_PATTERN_BS });
    const out: MatchedTab[] = [];
    for (const tab of tabs) {
      if (typeof tab.id !== "number" || !tab.url) continue;
      try {
        const parsed = new URL(tab.url);
        const path = parsed.pathname;
        const hash = parsed.hash;
        if (def.excludePrefix !== undefined && path.startsWith(def.excludePrefix)) continue;
        if (def.excludeHashFragment !== undefined && hash.includes(def.excludeHashFragment)) continue;
        if (!path.startsWith(def.prefix)) continue;
        out.push({ tabId: tab.id, url: tab.url });
      } catch {
        // ignore parse failures
      }
    }
    return out;
  } catch (err) {
    log.warn("tab-supervisor: query failed", { prefix: def.prefix, err: String(err) });
    return [];
  }
}

async function ensureOne(def: MainTabDef): Promise<void> {
  const matches = await findMatchingTabs(def);
  if (matches.length > 0) return;
  try {
    const tab = await chrome.tabs.create({ url: def.url, active: false });
    log.info("tab-supervisor: created", { label: def.label, tabId: tab.id ?? null });
  } catch (err) {
    log.warn("tab-supervisor: create failed", { label: def.label, err: String(err) });
  }
}

export async function ensureMainTabs(): Promise<void> {
  for (const def of MAIN_TABS) await ensureOne(def);
}

async function reloadOne(def: MainTabDef): Promise<void> {
  const matches = await findMatchingTabs(def);
  for (const m of matches) {
    try {
      await chrome.tabs.reload(m.tabId);
      log.info("tab-supervisor: reloaded", { label: def.label, tabId: m.tabId });
    } catch (err) {
      log.warn("tab-supervisor: reload failed", { label: def.label, tabId: m.tabId, err: String(err) });
    }
  }
}

export async function reloadMainTabsNow(): Promise<{ reloaded: number }> {
  let count = 0;
  for (const def of MAIN_TABS) {
    const matches = await findMatchingTabs(def);
    for (const m of matches) {
      try {
        await chrome.tabs.reload(m.tabId);
        count++;
      } catch {
        // skip
      }
    }
  }
  await setLastReloadAt(Date.now());
  log.info("tab-supervisor: manual reload pass complete", { reloaded: count });
  return { reloaded: count };
}

export async function getReloadIntervalMinutes(): Promise<number> {
  try {
    const obj = await chrome.storage.local.get(RELOAD_INTERVAL_STORAGE_KEY);
    const v = obj[RELOAD_INTERVAL_STORAGE_KEY];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
  } catch {
    // ignore
  }
  return DEFAULT_RELOAD_MINUTES;
}

export async function setReloadIntervalMinutes(minutes: number): Promise<void> {
  if (!Number.isFinite(minutes) || minutes < 0) return;
  try {
    await chrome.storage.local.set({ [RELOAD_INTERVAL_STORAGE_KEY]: minutes });
    log.info("tab-supervisor: reload interval set", { minutes });
  } catch (err) {
    log.warn("tab-supervisor: setReloadIntervalMinutes failed", { err: String(err) });
  }
}

async function getLastReloadAt(): Promise<number> {
  try {
    const obj = await chrome.storage.local.get(LAST_RELOAD_AT_STORAGE_KEY);
    const v = obj[LAST_RELOAD_AT_STORAGE_KEY];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  } catch {
    // ignore
  }
  return 0;
}

async function setLastReloadAt(t: number): Promise<void> {
  try {
    await chrome.storage.local.set({ [LAST_RELOAD_AT_STORAGE_KEY]: t });
  } catch {
    // ignore
  }
}

/**
 * Called from the 60s reload alarm. Reads the user-configured interval
 * from storage every fire (so popup updates take effect on the next
 * minute boundary without a SW restart). Skips the work when interval is
 * 0 or the elapsed time since the last reload is below the threshold.
 */
export async function maybeReloadMainTabs(): Promise<void> {
  const minutes = await getReloadIntervalMinutes();
  if (minutes === 0) return;
  const last = await getLastReloadAt();
  const elapsed = Date.now() - last;
  const target = minutes * 60 * 1000;
  if (elapsed < target) return;
  log.info("tab-supervisor: periodic reload firing", { interval_min: minutes, elapsed_ms: elapsed });
  for (const def of MAIN_TABS) await reloadOne(def);
  await setLastReloadAt(Date.now());
}

export function startTabSupervisor(): void {
  void chrome.alarms.create(TAB_ENSURE_ALARM, { periodInMinutes: ENSURE_ALARM_MIN });
  void chrome.alarms.create(TAB_RELOAD_ALARM, { periodInMinutes: RELOAD_ALARM_MIN });
  log.info("tab-supervisor: alarms scheduled", {
    ensure_min: ENSURE_ALARM_MIN,
    reload_check_min: RELOAD_ALARM_MIN,
  });
}

/** Back-compat shim for callers still importing the old API. */
export async function openBusinessSuiteTabs(): Promise<void> {
  await ensureMainTabs();
}
