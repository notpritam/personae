// extension/src/content/comment-scraper.ts
// Scrapes the post-detail pane currently open in the IG comments inbox.
// Returns { meta_post_id, caption, comments[], … } so the monitor can push
// it to the WS bridge.
//
// Distinct from thread-scraper (DMs). Lives alongside comments-monitor and
// is invoked from there after the monitor clicks each post row.

import { log } from "../shared/logger.js";

const DETAIL_VIEW_SELECTOR = '[data-pagelet="BizP13NInboxIGPostDetailView"]';
const DETAIL_HEADER_SELECTOR = '[data-pagelet="BizInboxDetailViewHeaderSectionWrapper"]';
const COMMENT_ROW_SELECTOR = `${DETAIL_VIEW_SELECTOR} .x78zum5.x2lwn1j.xeuugli.x1ybmbna`;
const VIEW_MORE_BTN_SELECTOR = `${DETAIL_VIEW_SELECTOR} button._4jy0`;
const ADD_COMMENT_TEXTAREA = `${DETAIL_VIEW_SELECTOR} textarea[placeholder*="Add a comment"]`;

export interface ScrapedCommentEntry {
  commenter_handle: string;
  commenter_display: string;
  commenter_avatar_url?: string;
  text: string;
  utime: number;
  ts_relative: string;
  likes_count: number;
}

export interface ScrapedPostDetail {
  meta_post_id: string;
  caption: string;
  media_url?: string;
  thumbnail_url?: string;
  media_type?: "reel" | "photo" | "carousel" | "video" | "unknown";
  likes_count?: number;
  comments_count?: number;
  posted_at_text?: string;
  posted_at_utime?: number;
  /** Account handle that owns the post (e.g. "_sasaki.rin"). Scraped from
   *  the post-preview right pane in the detail view. */
  owner_handle?: string;
  comments: ScrapedCommentEntry[];
  exhaustive: boolean;
}

function text(el: Element | null | undefined): string {
  return el?.textContent?.trim() ?? "";
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// Pull selected_item_id from the current URL — Meta updates this query
// param when a post row is clicked.
function readMetaPostIdFromUrl(): string | null {
  try {
    const url = new URL(location.href);
    const sel = url.searchParams.get("selected_item_id");
    return sel && sel.length > 0 ? sel : null;
  } catch {
    return null;
  }
}

function findDetailView(): HTMLElement | null {
  return document.querySelector<HTMLElement>(DETAIL_VIEW_SELECTOR);
}

function findDetailHeader(): HTMLElement | null {
  return document.querySelector<HTMLElement>(DETAIL_HEADER_SELECTOR);
}

export async function waitForDetailView(timeoutMs = 8_000): Promise<HTMLElement | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const detail = findDetailView();
    if (detail !== null) return detail;
    await sleep(150);
  }
  return null;
}

// Click the "View more comments (N)" button repeatedly until it's gone or we
// hit the cap. Returns true when the thread was fully loaded.
async function expandAllComments(detail: HTMLElement, cap = 8): Promise<boolean> {
  for (let i = 0; i < cap; i++) {
    const btn = detail.querySelector<HTMLElement>(
      VIEW_MORE_BTN_SELECTOR.replace(`${DETAIL_VIEW_SELECTOR} `, ""),
    );
    const labelText = text(btn);
    if (!btn || labelText.length === 0 || !labelText.toLowerCase().includes("more comments")) return true;
    btn.click();
    log.info("comment-scraper: clicked view more comments", { pass: i + 1 });
    await sleep(900); // give Meta time to fetch + render
  }
  return false;
}

// Parse the post header — caption (the `<h3>` line for "Instagram video" or
// the actual operator caption), like + comment + posted_at line.
function scrapeHeaderStats(): {
  caption: string;
  likes_count?: number;
  comments_count?: number;
  posted_at_text?: string;
} {
  const header = findDetailHeader();
  if (!header) return { caption: "" };
  const heading = header.querySelector<HTMLElement>('[role="heading"][aria-level="3"]');
  const caption = text(heading);

  // Likes + comments + date line: ".fsm.fwn.fcg" with text like
  // "223 likes · 35 comments · 9 May" or with a livetimestamp abbr.
  const statsLine = header.querySelector<HTMLElement>(".fsm.fwn.fcg");
  let likes_count: number | undefined;
  let comments_count: number | undefined;
  let posted_at_text: string | undefined;
  if (statsLine) {
    const txt = text(statsLine);
    const likesM = /([\d,]+)\s+likes?/i.exec(txt);
    const commentsM = /([\d,]+)\s+comments?/i.exec(txt);
    if (likesM && likesM[1]) likes_count = parseInt(likesM[1].replace(/,/g, ""), 10);
    if (commentsM && commentsM[1]) comments_count = parseInt(commentsM[1].replace(/,/g, ""), 10);
    const dateAbbr = statsLine.querySelector<HTMLElement>("abbr.livetimestamp");
    if (dateAbbr) {
      posted_at_text = dateAbbr.getAttribute("aria-label") ?? text(dateAbbr);
    } else {
      // Fall back to the last "·"-separated token.
      const parts = txt.split("·");
      posted_at_text = (parts.length > 0 ? parts[parts.length - 1]! : "").trim();
    }
  }

  return {
    caption,
    ...(likes_count !== undefined ? { likes_count } : {}),
    ...(comments_count !== undefined ? { comments_count } : {}),
    ...(posted_at_text !== undefined ? { posted_at_text } : {}),
  };
}

function scrapeMediaInfo(): {
  media_url?: string;
  media_type?: ScrapedPostDetail["media_type"];
} {
  // Detail view has a <video> or <img>. Look in the right pane (the post
  // preview column, NOT the avatar bubble of commenters).
  const detail = findDetailView();
  if (!detail) return {};
  const video = detail.querySelector<HTMLVideoElement>("video[src]");
  if (video?.src) {
    return { media_url: video.src, media_type: "reel" };
  }
  // Look for the main post image (not a 24x24 avatar). The post media tends
  // to be substantially larger; we filter by natural size.
  const imgs = Array.from(detail.querySelectorAll<HTMLImageElement>("img.img"));
  let best: { src: string; area: number } | null = null;
  for (const img of imgs) {
    if (!img.src) continue;
    if (img.src.includes("emoji.php")) continue;
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    if (w <= 48 || h <= 48) continue;
    const area = w * h;
    if (!best || area > best.area) best = { src: img.src, area };
  }
  if (best) return { media_url: best.src, media_type: "photo" };
  return {};
}

function parseLikesCountLabel(s: string): number {
  // "1 like" / "12 likes" — IG strips the number-K conversion for low counts.
  const m = /([\d,]+)\s+like/i.exec(s);
  if (!m || !m[1]) return 0;
  return parseInt(m[1].replace(/,/g, ""), 10);
}

// Parse human-readable IG dates ("3 May 2026", "9 May", "yesterday") to a
// Unix-seconds timestamp. Falls back to undefined when we can't make sense
// of it — the server already keeps the raw text in posted_at_text.
function parseHumanDateToUtime(raw: string): number | undefined {
  const s = raw.trim();
  if (s.length === 0) return undefined;
  // Day-Month-Year ("3 May 2026") and Day-Month ("9 May") variants.
  const dmy = /^(\d{1,2})\s+([A-Za-z]+)(?:\s+(\d{4}))?$/.exec(s);
  if (dmy) {
    const day = parseInt(dmy[1] ?? "", 10);
    const monthName = dmy[2] ?? "";
    const yearStr = dmy[3];
    const year = yearStr ? parseInt(yearStr, 10) : new Date().getUTCFullYear();
    const monthIdx = [
      "jan",
      "feb",
      "mar",
      "apr",
      "may",
      "jun",
      "jul",
      "aug",
      "sep",
      "oct",
      "nov",
      "dec",
    ].indexOf(monthName.slice(0, 3).toLowerCase());
    if (monthIdx >= 0 && Number.isFinite(day)) {
      const d = new Date(Date.UTC(year, monthIdx, day));
      return Math.floor(d.getTime() / 1000);
    }
  }
  // Last-resort: let Date.parse try. Returns NaN on failure.
  const ms = Date.parse(s);
  if (Number.isFinite(ms)) return Math.floor(ms / 1000);
  return undefined;
}

// Right-pane post preview info — likes, posted_at, owner handle, real
// caption. Living inside BizP13NInboxIGPostDetailView, after the video/img
// element. This is the source of truth for post identity; the header
// section (.fsm.fwn.fcg) often just says "Instagram video" with no caption.
function scrapePostPreviewBlock(): {
  caption?: string;
  likes_count?: number;
  posted_at_text?: string;
  posted_at_utime?: number;
  owner_handle?: string;
} {
  const detail = findDetailView();
  if (!detail) return {};

  // The right pane has a "likes + date" header div with class chain ending
  // in .xnuq7ks.xyqdw3p. Inside it: ".x1faq86j.x117nqv4" (likes) and
  // ".x17ddzgb.x3nfvp2.x18mqm2i" (date). After that container, an
  // ".xmzs88n.x1iorvi4" span carries the owner handle, then a separate
  // sibling span contains the caption.
  const previewHeader = detail.querySelector<HTMLElement>(".xnuq7ks.xyqdw3p");
  if (!previewHeader) return {};

  // Likes — match any div inside the preview header whose text matches "N like(s)".
  let likes_count: number | undefined;
  const likeDivs = previewHeader.querySelectorAll<HTMLElement>("div");
  for (const div of likeDivs) {
    const t = text(div);
    if (/\d/.test(t) && /like/i.test(t)) {
      const n = parseLikesCountLabel(t);
      if (n > 0 || /^0\s+/.test(t)) {
        likes_count = n;
        break;
      }
    }
  }

  // Date — sibling of the likes div in the same header. Usually a small
  // muted ".x17ddzgb" div. We pick the first sibling div that ISN'T the
  // likes one.
  let posted_at_text: string | undefined;
  for (const div of likeDivs) {
    const t = text(div);
    if (t.length > 0 && !/like/i.test(t)) {
      posted_at_text = t;
      break;
    }
  }
  const posted_at_utime = posted_at_text ? parseHumanDateToUtime(posted_at_text) : undefined;

  // Owner handle — the ".x1iorvi4" span lives outside the header but inside
  // the same right-pane container.
  const ownerEl = previewHeader.parentElement?.querySelector<HTMLElement>("span.x1iorvi4");
  const owner_handle = text(ownerEl) || undefined;

  // Caption — the span that comes AFTER the owner handle in the right pane.
  // Structure (from operator's HTML):
  //   <div header (likes+date) /><span owner /><span><span>caption</span></span>
  let caption: string | undefined;
  if (ownerEl) {
    let sib = ownerEl.nextElementSibling;
    while (sib !== null) {
      const t = text(sib);
      if (t.length > 0) {
        caption = t;
        break;
      }
      sib = sib.nextElementSibling;
    }
  }

  return {
    ...(caption !== undefined ? { caption } : {}),
    ...(likes_count !== undefined ? { likes_count } : {}),
    ...(posted_at_text !== undefined ? { posted_at_text } : {}),
    ...(posted_at_utime !== undefined ? { posted_at_utime } : {}),
    ...(owner_handle !== undefined ? { owner_handle } : {}),
  };
}

function scrapeOneComment(row: HTMLElement): ScrapedCommentEntry | null {
  // Handle — innermost span inside the row's leading <a> with class chain
  // ending in .xt0b8zv.
  const handleEl = row.querySelector<HTMLElement>("a[href] span.xt0b8zv");
  const commenter_handle = text(handleEl);
  if (commenter_handle.length === 0) return null;

  // Comment body — sibling `span.x1nxh6w3` of the link, NOT the handle span.
  // We pick the outer text-bearing span and skip emoji-image overlays.
  const bodyEl = row.querySelector<HTMLElement>("span.x1nxh6w3.x78zum5.x6s0dn4");
  // textContent includes emoji `_6qdm` overlays which IG renders as
  // background-image divs with the literal glyph as fallback text; that's
  // exactly what we want.
  const fullText = text(bodyEl);
  // Strip the leading handle (it's the FIRST child link in the same span tree
  // sometimes — but our query targets the body span specifically).
  const cleanText = fullText.replace(new RegExp(`^${commenter_handle}\\s*`), "").trim();

  // Timestamp — abbr.livetimestamp inside the row's meta line.
  const ts = row.querySelector<HTMLElement>("abbr.livetimestamp[data-utime]");
  const utimeStr = ts?.getAttribute("data-utime") ?? "";
  const utime = utimeStr ? parseInt(utimeStr, 10) : NaN;
  if (!Number.isFinite(utime)) return null;
  const ts_relative = text(ts) || "";

  // Likes count — sits in a div.x1ys307a sibling with text "N like(s)" or
  // absent when zero.
  const likesEl = row.querySelector<HTMLElement>("div.x1ys307a");
  const likes_count = likesEl ? parseLikesCountLabel(text(likesEl)) : 0;

  // Avatar — first .x10cdfl8 img inside the row.
  const avatarEl = row.querySelector<HTMLImageElement>(".x10cdfl8 img.img");
  const commenter_avatar_url = avatarEl?.src || undefined;

  const entry: ScrapedCommentEntry = {
    commenter_handle,
    commenter_display: commenter_handle,
    text: cleanText,
    utime,
    ts_relative,
    likes_count,
  };
  if (commenter_avatar_url !== undefined) entry.commenter_avatar_url = commenter_avatar_url;
  return entry;
}

function scrapeComments(): { comments: ScrapedCommentEntry[]; raw: number } {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(COMMENT_ROW_SELECTOR));
  const out: ScrapedCommentEntry[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const entry = scrapeOneComment(row);
    if (!entry) continue;
    const key = `${entry.commenter_handle}|${entry.utime}|${entry.text.slice(0, 40)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return { comments: out, raw: rows.length };
}

// Confirms the composer is loaded — used as the "detail view fully rendered"
// signal so we don't scrape mid-load and miss late-mounted comments.
function detailIsHydrated(): boolean {
  return document.querySelector(ADD_COMMENT_TEXTAREA) !== null;
}

async function waitForHydration(timeoutMs = 6_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (detailIsHydrated()) return true;
    await sleep(200);
  }
  return false;
}

export async function scrapeCurrentPostDetail(): Promise<ScrapedPostDetail | null> {
  const metaId = readMetaPostIdFromUrl();
  if (metaId === null) {
    log.warn("comment-scraper: no selected_item_id in URL — not on a post detail");
    return null;
  }
  const detail = await waitForDetailView();
  if (detail === null) {
    log.warn("comment-scraper: detail view didn't mount");
    return null;
  }
  await waitForHydration();

  const header = scrapeHeaderStats();
  const preview = scrapePostPreviewBlock();
  const media = scrapeMediaInfo();
  const exhaustive = await expandAllComments(detail);
  const { comments, raw } = scrapeComments();

  // Prefer the right-pane preview values over the inbox-header values
  // wherever both exist — the header often returns "Instagram video" and
  // misses post-specific data we want.
  const caption =
    (preview.caption && preview.caption !== "Instagram video" ? preview.caption : header.caption) ||
    header.caption;
  const likes_count = preview.likes_count ?? header.likes_count;
  const posted_at_text = preview.posted_at_text ?? header.posted_at_text;

  log.info("comment-scraper: pass complete", {
    meta_post_id: metaId,
    raw_rows: raw,
    comments: comments.length,
    exhaustive,
    has_caption: caption.length > 0 && caption !== "Instagram video",
    has_likes: likes_count !== undefined,
    has_date: posted_at_text !== undefined,
  });

  return {
    meta_post_id: metaId,
    caption,
    ...(media.media_url !== undefined ? { media_url: media.media_url } : {}),
    ...(media.media_type !== undefined ? { media_type: media.media_type } : {}),
    ...(likes_count !== undefined ? { likes_count } : {}),
    ...(header.comments_count !== undefined ? { comments_count: header.comments_count } : {}),
    ...(posted_at_text !== undefined ? { posted_at_text } : {}),
    ...(preview.posted_at_utime !== undefined ? { posted_at_utime: preview.posted_at_utime } : {}),
    ...(preview.owner_handle !== undefined ? { owner_handle: preview.owner_handle } : {}),
    comments,
    exhaustive,
  };
}
