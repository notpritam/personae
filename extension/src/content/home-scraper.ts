// extension/src/content/home-scraper.ts
// Periodic scraper for the Business Suite Home page. Runs every 60s,
// extracts profile / followers / to-do comments / recent posts, and pushes
// a typed home_snapshot via runtime message to the SW which forwards over WS.

import { log } from "../shared/logger.js";
import type { StatusWidget } from "./status-widget.js";

const SCRAPE_INTERVAL_MS = 60_000;
const FIRST_SCRAPE_DELAY_MS = 5_000;

export interface HomeProfile {
  handle: string;
  profile_image_url?: string;
  platform: string;
}
export interface HomeInsights {
  followers: number;
}
export interface HomeTodoComment {
  selected_item_id: string;
  thread_url: string;
  commenter_handle: string;
  comment_text: string;
  and_others_text?: string;
  timestamp_relative: string;
  post_thumbnail_url?: string;
}
export interface HomeTodos {
  unread_comments_total: number;
  comments: HomeTodoComment[];
}
export interface HomeRecentPost {
  content_id: string;
  caption?: string;
  posted_at_text?: string;
  posted_at?: string | null;
  thumbnail_url?: string;
  post_type: "post" | "reel" | "carousel";
  insights_url?: string;
}
export interface HomeSnapshot {
  platform: string;
  scraped_at: string;
  profile: HomeProfile;
  insights: HomeInsights;
  todos: HomeTodos;
  recent_posts: HomeRecentPost[];
}

function extensionContextAlive(): boolean {
  try {
    return typeof chrome !== "undefined" && chrome.runtime?.id !== undefined;
  } catch {
    return false;
  }
}

export function startHomeScraper(widget?: StatusWidget): () => void {
  log.info("home-scraper: started");
  let id: ReturnType<typeof setInterval> | null = null;
  const tick = (): void => {
    if (!extensionContextAlive()) {
      if (id !== null) {
        clearInterval(id);
        id = null;
      }
      log.warn("home-scraper: extension context invalidated — stopped (reload this tab)");
      return;
    }
    try {
      const snap = scrapeHome();
      if (snap === null) {
        log.info("home-scraper: nothing to scrape this pass (page not ready)");
        return;
      }
      log.info("home-scraper: snapshot", {
        followers: snap.insights.followers,
        unread_comments: snap.todos.unread_comments_total,
        comment_rows: snap.todos.comments.length,
        recent_posts: snap.recent_posts.length,
      });
      void chrome.runtime.sendMessage({ kind: "home_snapshot", payload: snap });
      widget?.recordActivity(
        "home_snapshot",
        `followers ${snap.insights.followers} · posts ${snap.recent_posts.length} · todos ${snap.todos.unread_comments_total}`,
      );
    } catch (e) {
      log.warn("home-scraper: pass threw", e);
      widget?.recordError(String(e));
    }
  };
  const first = setTimeout(tick, FIRST_SCRAPE_DELAY_MS);
  id = setInterval(tick, SCRAPE_INTERVAL_MS);
  return (): void => {
    clearTimeout(first);
    if (id !== null) clearInterval(id);
  };
}

function text(el: Element | null | undefined): string {
  return el?.textContent?.trim() ?? "";
}

function scrapeHome(): HomeSnapshot | null {
  // Profile block
  const profileBlock = document.querySelector<HTMLElement>(
    '[data-surface*="mbs_home_page:header_profile_name"]',
  );
  if (!profileBlock) return null;
  const handleEl = profileBlock.querySelector<HTMLElement>('[role="heading"][aria-level="1"]');
  const handle = text(handleEl);
  if (!handle) return null;
  const platformImg = profileBlock.querySelector<HTMLImageElement>('img[alt="Instagram"]');
  const platform = platformImg?.alt?.toLowerCase() ?? "instagram";
  let profile_image_url: string | undefined;
  // Look upward / nearby for the 68×68 round profile img
  const root = profileBlock.closest<HTMLElement>(".x1ju324g") ?? document;
  const bigImg = root.querySelector<HTMLImageElement>('img.img[height="68"]');
  if (bigImg?.src) profile_image_url = bigImg.src;

  // Followers chip
  const insightsBlock = document.querySelector<HTMLElement>('[data-surface*="lib:header_insights_wrapper"]');
  let followers = 0;
  if (insightsBlock) {
    const spans = Array.from(insightsBlock.querySelectorAll<HTMLElement>("span"));
    for (const s of spans) {
      const t = text(s);
      if (/^[0-9][0-9,.]*[KMB]?$/i.test(t)) {
        // Strip commas; parse leading number; ignore K/M/B suffixes for v1
        const n = parseInt(t.replace(/[^0-9]/g, ""), 10);
        if (Number.isFinite(n)) {
          followers = n;
          break;
        }
      }
    }
  }

  // Updates card — unread comments
  const updatesCard = document.querySelector<HTMLElement>(
    '[data-surface*="lib:bizweb_home:modular_updates_card"]',
  );
  let unread_comments_total = 0;
  const comments: HomeTodoComment[] = [];
  if (updatesCard !== null) {
    const status = updatesCard.querySelector<HTMLElement>('[role="status"]');
    if (status) {
      const m = /^\s*(\d+)\b/.exec(text(status));
      if (m && m[1]) unread_comments_total = parseInt(m[1], 10);
    }
    // Per-comment rows
    const rows = Array.from(
      updatesCard.querySelectorAll<HTMLAnchorElement>('a[data-surface*="lib:updates_card_comments_row"]'),
    );
    for (const row of rows) {
      try {
        const u = new URL(row.href, location.href);
        const selected_item_id = u.searchParams.get("selected_item_id") ?? "";
        if (!selected_item_id) continue;
        // The two text divs: handle + comment_text. Use querySelectorAll to find them.
        const handleDivs = row.querySelectorAll<HTMLElement>(".x3aesyq, .x1i9suas");
        const commenter_handle = text(handleDivs[0] ?? null);
        const commentTextDiv = handleDivs[1]?.querySelector<HTMLElement>("div");
        const comment_text = text(commentTextDiv ?? null);
        const andOthersEl = row.querySelector<HTMLElement>(".xdwrcjd span");
        const and_others_text = text(andOthersEl ?? null) || undefined;
        // Timestamp lives in the trailing span
        const timestampEl = row.querySelector<HTMLElement>(".x46jg8d span");
        const timestamp_relative = text(timestampEl ?? null);
        // Post thumbnail (32×32-ish, NOT the platform ribbon icon)
        const thumb = Array.from(row.querySelectorAll<HTMLImageElement>("img.img")).find(
          (img) => img.alt !== "Instagram",
        );
        const post_thumbnail_url = thumb?.src;

        const entry: HomeTodoComment = {
          selected_item_id,
          thread_url: row.href,
          commenter_handle,
          comment_text,
          timestamp_relative,
        };
        if (and_others_text !== undefined) entry.and_others_text = and_others_text;
        if (post_thumbnail_url !== undefined) entry.post_thumbnail_url = post_thumbnail_url;
        comments.push(entry);
      } catch (e) {
        log.warn("home-scraper: comment row parse failed", e);
      }
    }
  }

  // Recent posts
  const recent_posts: HomeRecentPost[] = [];
  const postWrappers = Array.from(
    document.querySelectorAll<HTMLElement>('[data-surface*="recent_posts_grid_item"]'),
  );
  for (const wrap of postWrappers) {
    try {
      const surface = wrap.getAttribute("data-surface") ?? "";
      const m = /recent_posts_grid_item(\d+)/.exec(surface);
      if (!m || !m[1]) continue;
      const content_id = m[1];
      // Wrappers can be nested; the OUTER one is the menuitem. Skip the
      // inner "lwi-ad-account-linking-button" sub-surfaces.
      if (surface.includes("/lib:lwi-ad-account-linking-button")) continue;
      if (surface.includes("/lib:grid-card-post-item-button-see-fdbf")) continue;

      const heading = wrap.querySelector<HTMLElement>('[role="heading"][aria-level="4"]');
      const caption = text(heading ?? null) || undefined;
      // posted_at_text — the sibling text div BELOW the heading
      let posted_at_text: string | undefined;
      if (heading) {
        const sibling = heading.nextElementSibling as HTMLElement | null;
        posted_at_text = text(sibling) || undefined;
      }
      let posted_at: string | null | undefined;
      if (posted_at_text !== undefined) {
        const d = new Date(posted_at_text);
        posted_at = Number.isFinite(d.getTime()) ? d.toISOString() : null;
      }
      const thumbImg = wrap.querySelector<HTMLImageElement>("img.xl1xv1r");
      const thumbnail_url = thumbImg?.src;

      // post_type heuristic by SVG path d
      let post_type: "post" | "reel" | "carousel" = "post";
      const svgPath = wrap.querySelector<SVGPathElement>("svg path");
      const d = svgPath?.getAttribute("d") ?? "";
      if (d.startsWith("M11.717")) post_type = "reel";
      else if (d.startsWith("M8 11") || d.startsWith("M1.565")) post_type = "carousel";

      const insightsA = wrap.querySelector<HTMLAnchorElement>('a[href*="/latest/insights/object_insights/"]');
      const insights_url = insightsA?.href;

      const entry: HomeRecentPost = { content_id, post_type };
      if (caption !== undefined) entry.caption = caption;
      if (posted_at_text !== undefined) entry.posted_at_text = posted_at_text;
      if (posted_at !== undefined) entry.posted_at = posted_at;
      if (thumbnail_url !== undefined) entry.thumbnail_url = thumbnail_url;
      if (insights_url !== undefined) entry.insights_url = insights_url;
      recent_posts.push(entry);
    } catch (e) {
      log.warn("home-scraper: post item parse failed", e);
    }
  }

  // Dedup recent_posts by content_id (the wrapper selector can match nested elements)
  const dedup: HomeRecentPost[] = [];
  const seen = new Set<string>();
  for (const p of recent_posts) {
    if (seen.has(p.content_id)) continue;
    seen.add(p.content_id);
    dedup.push(p);
  }

  const snap: HomeSnapshot = {
    platform,
    scraped_at: new Date().toISOString(),
    profile: {
      handle,
      platform,
      ...(profile_image_url !== undefined ? { profile_image_url } : {}),
    },
    insights: { followers },
    todos: { unread_comments_total, comments },
    recent_posts: dedup,
  };
  return snap;
}
