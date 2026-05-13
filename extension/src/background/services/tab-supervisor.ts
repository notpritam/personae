// extension/src/background/services/tab-supervisor.ts
// Opens the two Business Suite tabs ONCE after the WS connects. Tabs are not
// pinned, are opened active:false (background), and are NOT auto-reopened if
// the user closes them. Only a fresh browser startup or extension reload
// triggers them again.

import { log } from "../../shared/logger.js";

const HOME_URL =
  "https://business.facebook.com/latest/home?nav_ref=bm_home_redirect&business_id=2345105089329389&asset_id=1073328389201381";
const INBOX_URL =
  "https://business.facebook.com/latest/inbox/all/?business_id=2345105089329389&asset_id=1073328389201381";
const COMMENTS_URL =
  "https://business.facebook.com/latest/inbox/instagram?asset_id=1073328389201381&business_id=2345105089329389";

const HOME_PATH_PREFIX = "/latest/home";
const INBOX_PATH_PREFIX = "/latest/inbox/all";
// Careful: /latest/inbox/instagram_direct is the DM channel; we want only
// the bare comments URL prefix (/latest/inbox/instagram?...) not the
// _direct subroute.
const COMMENTS_PATH_PREFIX = "/latest/inbox/instagram";
const COMMENTS_DIRECT_PATH_PREFIX = "/latest/inbox/instagram_direct";
const URL_PATTERN_BS = "https://business.facebook.com/latest/*";

let openedThisSession = false;

async function tabExistsAtPrefix(prefix: string, excludePrefix?: string): Promise<boolean> {
  try {
    const matches = await chrome.tabs.query({ url: URL_PATTERN_BS });
    return matches.some((tab) => {
      if (!tab.url) return false;
      try {
        const path = new URL(tab.url).pathname;
        if (excludePrefix !== undefined && path.startsWith(excludePrefix)) return false;
        return path.startsWith(prefix);
      } catch {
        return false;
      }
    });
  } catch (err) {
    log.warn("tab-supervisor: query failed", { prefix, err: String(err) });
    return false;
  }
}

async function openOne(
  label: "home" | "inbox" | "comments",
  url: string,
  prefix: string,
  excludePrefix?: string,
): Promise<void> {
  const exists = await tabExistsAtPrefix(prefix, excludePrefix);
  if (exists) {
    log.info("tab-supervisor: tab already open, skipping", { label });
    return;
  }
  try {
    const tab = await chrome.tabs.create({ url, active: false });
    log.info("tab-supervisor: created", { label, tabId: tab.id ?? null });
  } catch (err) {
    log.warn("tab-supervisor: create failed", { label, err: String(err) });
  }
}

export async function openBusinessSuiteTabs(): Promise<void> {
  if (openedThisSession) {
    log.info("tab-supervisor: already opened this session, no-op");
    return;
  }
  openedThisSession = true;
  log.info("tab-supervisor: opening home + inbox + comments tabs");
  await openOne("home", HOME_URL, HOME_PATH_PREFIX);
  await openOne("inbox", INBOX_URL, INBOX_PATH_PREFIX);
  await openOne("comments", COMMENTS_URL, COMMENTS_PATH_PREFIX, COMMENTS_DIRECT_PATH_PREFIX);
}

export function resetOpenedFlag(): void {
  // Re-arm so a future reconnect after a manual close can re-open. Not
  // currently called automatically.
  openedThisSession = false;
}
