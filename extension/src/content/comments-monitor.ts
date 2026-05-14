// extension/src/content/comments-monitor.ts
// Runs on https://business.facebook.com/latest/inbox/instagram (the IG
// COMMENTS inbox, not the DM inbox). Scrapes the post-list rail every
// 30min and pushes an instagram_posts_snapshot WS message via the
// background SW.
//
// P1 scope: post list only. Per-post comment scraping (worker tabs in
// batches of 5) lands in P2.

import { log } from "../shared/logger.js";
import type { StatusWidget } from "./status-widget.js";
import { scrapeCurrentPostDetail, waitForDetailView } from "./comment-scraper.js";

// Self-test for orphaned content scripts (after extension reload, old tabs
// hold a stale chrome.runtime). Each module duplicates this — they're
// independently invalidated and can't import across the boundary safely.
function extensionContextAlive(): boolean {
  try {
    return typeof chrome !== "undefined" && chrome.runtime?.id !== undefined;
  } catch {
    return false;
  }
}

// TEMP: 60s while we exercise the pipeline end-to-end. Will bump back to
// the planned 30min once we've watched a full pass land cleanly.
const SCRAPE_INTERVAL_MS = 60 * 1000;
const POST_LIST_ROW_SELECTOR = '[data-pagelet="BizP13NInboxCommentListView"] [class*="_at41"]';

// Between-post settle time. After clicking a row, BS pushes the new
// selected_item_id into the URL and starts hydrating the detail pane.
// We give it this long after the URL change before scraping.
const POST_HYDRATE_WAIT_MS = 2_500;
// Cap how many posts we scrape per pass — at 5-8s per post a long scroll
// can otherwise wedge the tab. Operator can re-trigger manually.
const POSTS_PER_PASS = 15;

interface PostListRow {
  caption: string;
  commenter_preview?: string;
  last_activity_utime?: number;
  last_activity_text?: string;
  thumbnail_url?: string;
}

function text(el: Element | null | undefined): string {
  return el?.textContent?.trim() ?? "";
}

function extractRow(node: HTMLElement): PostListRow | null {
  // Title/caption is the first .x12nagc inside the row's body. BS uses
  // "Instagram video" when no caption is set; otherwise it's the operator's
  // caption text.
  const captionEl = node.querySelector<HTMLElement>(".x12nagc");
  const caption = text(captionEl);
  if (caption.length === 0) return null;

  // Commenter preview line — e.g. "Jimy Carlos, Mark Marbley and 29 others
  // commented". Lives in _at42 ._4ik4 ._4ik5.
  const previewEl = node.querySelector<HTMLElement>("._at42 ._4ik5 span span");
  const commenter_preview = text(previewEl) || undefined;

  // Timestamp — abbr.timestamp with data-utime (seconds).
  const ts = node.querySelector<HTMLElement>("abbr.timestamp[data-utime]");
  const utimeStr = ts?.getAttribute("data-utime") ?? "";
  const utimeNum = utimeStr ? parseInt(utimeStr, 10) : NaN;
  const last_activity_utime = Number.isFinite(utimeNum) ? utimeNum : undefined;
  const last_activity_text = text(ts) || undefined;

  // Thumbnail — first img.img inside the avatar bubble container.
  const thumb = node.querySelector<HTMLImageElement>(".x1lliihq img.img");
  const thumbnail_url = thumb?.src || undefined;

  const row: PostListRow = { caption };
  if (commenter_preview !== undefined) row.commenter_preview = commenter_preview;
  if (last_activity_utime !== undefined) row.last_activity_utime = last_activity_utime;
  if (last_activity_text !== undefined) row.last_activity_text = last_activity_text;
  if (thumbnail_url !== undefined) row.thumbnail_url = thumbnail_url;
  return row;
}

function scrapePostList(): PostListRow[] {
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(POST_LIST_ROW_SELECTOR));
  const out: PostListRow[] = [];
  const seenKeys = new Set<string>();
  for (const node of nodes) {
    const row = extractRow(node);
    if (!row) continue;
    // Dedup on caption+utime — virtualised lists sometimes re-render rows.
    const key = `${row.caption}|${row.last_activity_utime ?? ""}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    out.push(row);
  }
  return out;
}

async function pushSnapshot(rows: PostListRow[]): Promise<void> {
  if (rows.length === 0) {
    log.info("comments-monitor: nothing to push (0 rows scraped)");
    return;
  }
  const payload = {
    scraped_at: new Date().toISOString(),
    posts: rows,
  };
  try {
    await chrome.runtime.sendMessage({ kind: "instagram_posts_snapshot", payload });
    log.info("comments-monitor: snapshot pushed", { count: rows.length });
  } catch (e) {
    log.warn("comments-monitor: push failed", e);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// Wait for location.search.selected_item_id to change to a different value
// from the previous one — indicates BS has navigated into the new post.
async function waitForPostSwitch(prevMetaId: string | null, timeoutMs = 5_000): Promise<string | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const url = new URL(location.href);
    const id = url.searchParams.get("selected_item_id");
    if (id !== null && id !== prevMetaId) return id;
    await sleep(120);
  }
  return null;
}

// Click each post-list row sequentially, scrape its detail pane, push to
// background. Locked design decision was "batches of 5 in parallel" but we
// can't open posts in separate tabs without knowing selected_item_id ahead
// of time — and capturing those requires clicking each row anyway. Doing it
// sequentially in-tab is the simplest correct approach. Revisit if a creator
// has so many posts that this pass takes >5min.
async function scrapeAllPostDetails(widget?: StatusWidget): Promise<number> {
  const rowNodes = Array.from(document.querySelectorAll<HTMLElement>(POST_LIST_ROW_SELECTOR)).slice(
    0,
    POSTS_PER_PASS,
  );
  let prevMetaId: string | null = new URL(location.href).searchParams.get("selected_item_id");
  let scraped = 0;
  for (let i = 0; i < rowNodes.length; i++) {
    const row = rowNodes[i];
    if (!row) continue;
    try {
      row.click();
      const metaId = await waitForPostSwitch(prevMetaId);
      if (metaId === null) {
        log.warn("comments-monitor: post switch didn't happen", { idx: i, prev: prevMetaId });
        continue;
      }
      prevMetaId = metaId;
      // Capture the row's thumbnail BEFORE the detail pane swaps. The right
      // pane shows a <video> with no poster, so the row's <img> in the post
      // list is our only static-image source for the dashboard grid card.
      const thumbEl = row.querySelector<HTMLImageElement>(".x1lliihq img.img");
      const rowThumbnailUrl = thumbEl?.src || undefined;
      // Let the detail view finish hydrating — comment-scraper has its own
      // waitForDetailView guard but BS sometimes mounts the pane skeleton
      // before populating comments, so we settle a beat first.
      await waitForDetailView(8_000);
      await sleep(POST_HYDRATE_WAIT_MS);

      const detail = await scrapeCurrentPostDetail();
      if (!detail) {
        log.warn("comments-monitor: detail scrape returned null", { idx: i, meta_post_id: metaId });
        continue;
      }
      const enriched = rowThumbnailUrl !== undefined ? { ...detail, thumbnail_url: rowThumbnailUrl } : detail;
      widget?.recordActivity("post_detail", `${detail.comments.length}c · ${detail.caption.slice(0, 30)}`);
      try {
        await chrome.runtime.sendMessage({ kind: "instagram_post_detail_snapshot", payload: enriched });
      } catch (e) {
        log.warn("comments-monitor: detail push failed", e);
      }
      scraped++;
    } catch (e) {
      log.warn("comments-monitor: row scrape threw", { idx: i, err: String(e) });
    }
  }
  return scraped;
}

// One-off post refresh — operator clicked Refresh/Deep validate in the
// dashboard. We mutate location.search to set selected_item_id and re-run
// the per-post scrape sequence for that single post. Doesn't disturb the
// 60s tick loop.
async function refreshSinglePost(metaPostId: string, widget?: StatusWidget): Promise<void> {
  const url = new URL(location.href);
  const prev = url.searchParams.get("selected_item_id");
  if (prev !== metaPostId) {
    url.searchParams.set("selected_item_id", metaPostId);
    // BS uses pushState routing; replace the URL without reload so the SPA
    // notices the change.
    history.replaceState(null, "", url.toString());
    // Fire a popstate so the React router picks it up.
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
  await sleep(POST_HYDRATE_WAIT_MS);
  const detail = await waitForDetailView();
  if (!detail) {
    log.warn("comments-monitor: refresh — detail view didn't mount", { meta_post_id: metaPostId });
    return;
  }
  await sleep(POST_HYDRATE_WAIT_MS);
  const result = await scrapeCurrentPostDetail();
  if (!result) {
    log.warn("comments-monitor: refresh — scrape returned null", { meta_post_id: metaPostId });
    return;
  }
  widget?.recordActivity("post_refresh", `${result.comments.length}c · ${result.caption.slice(0, 30)}`);
  try {
    await chrome.runtime.sendMessage({ kind: "instagram_post_detail_snapshot", payload: result });
    log.info("comments-monitor: refresh pushed", {
      meta_post_id: metaPostId,
      comments: result.comments.length,
    });
  } catch (e) {
    log.warn("comments-monitor: refresh push failed", e);
  }
}

export function startCommentsMonitor(widget?: StatusWidget): { stop: () => void } {
  log.info("comments-monitor: started");
  widget?.setRole("comments_monitor", "scraping every 30min");
  let cancelled = false;
  let interval: ReturnType<typeof setInterval> | null = null;
  // A single pass through scrapeAllPostDetails can take 5-8s per post and
  // we cap at 15 posts — easily 60-120s of work on a 60s interval. Without
  // this guard the next interval fires another tick that races with the
  // first, clicking different posts simultaneously and corrupting the
  // selected_item_id state.
  let tickInFlight = false;

  const tick = async (): Promise<void> => {
    if (cancelled) return;
    if (tickInFlight) {
      log.info("comments-monitor: skipping tick — previous still running");
      return;
    }
    if (!extensionContextAlive()) {
      if (interval !== null) {
        clearInterval(interval);
        interval = null;
      }
      cancelled = true;
      log.warn("comments-monitor: extension context invalidated — stopped (reload this tab)");
      return;
    }
    tickInFlight = true;
    try {
      const rows = scrapePostList();
      widget?.recordActivity("comments_post_list", `${rows.length} posts`);
      await pushSnapshot(rows);

      // P2: after pushing the post-list snapshot, click into each post and
      // scrape its comments. Sequential in-tab to keep complexity low.
      if (rows.length > 0) {
        widget?.recordActivity("post_details_starting", `${Math.min(rows.length, POSTS_PER_PASS)} posts`);
        const count = await scrapeAllPostDetails(widget);
        widget?.recordActivity("post_details_done", `${count} scraped`);
      }
    } catch (e) {
      log.warn("comments-monitor: tick threw", e);
      widget?.recordError(String(e));
    } finally {
      tickInFlight = false;
    }
  };

  // First pass after the page settles (waiting on the virtual list to render).
  setTimeout(() => void tick(), 3_000);
  interval = setInterval(() => void tick(), SCRAPE_INTERVAL_MS);

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.kind !== "refresh_post") return false;
    const metaPostId = typeof msg.meta_post_id === "string" ? msg.meta_post_id : "";
    if (metaPostId.length === 0) {
      sendResponse({ ok: false, reason: "no_meta_post_id" });
      return true;
    }
    log.info("comments-monitor: refresh_post received", {
      meta_post_id: metaPostId,
      deep: msg.deep === true,
    });
    refreshSinglePost(metaPostId, widget)
      .then(() => sendResponse({ ok: true }))
      .catch((e) => {
        log.warn("comments-monitor: refresh_post threw", e);
        sendResponse({ ok: false, reason: String(e) });
      });
    return true; // async response
  });

  return {
    stop: (): void => {
      cancelled = true;
      if (interval !== null) clearInterval(interval);
    },
  };
}
