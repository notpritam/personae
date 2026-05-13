// packages/persona/src/posts.ts
// Per-Instagram-post storage. The crawler scrapes the post list rail in BS
// and upserts each one through here. Files are source-of-truth; the SQLite
// post_index table (managed by apps/server) is a queryable mirror.
//
// post_id is a deterministic hash of (media_url + posted_at_utime) — Meta
// doesn't expose a stable id to the scraper, so we synthesise one. Same
// post_id across scrape passes lets us dedupe + track stats over time.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { atomicWrite } from "./atomic-write.js";
import { platformPostsDir, postContextPath, postMetadataPath, postStatePath } from "./workspace.js";

export type PostMediaType = "reel" | "photo" | "carousel" | "video" | "unknown";

export interface PostMetadata {
  schema_version: 1;
  post_id: string;
  platform: string;
  /** Canonical instagram.com URL when we can resolve it; null otherwise. */
  post_url: string | null;
  /** Direct CDN URL for the post media (mp4 / jpg). May expire — we keep it
   *  so the dashboard can render media without re-scraping until we
   *  download-to-disk in a later phase. */
  media_url: string | null;
  thumbnail_url: string | null;
  media_type: PostMediaType;
  caption: string;
  likes_count: number;
  comments_count: number;
  posted_at_text: string;
  posted_at_iso: string | null;
  posted_at_utime: number | null;
  first_scraped_at: string;
  last_scraped_at: string;
}

export interface PostState {
  schema_version: 1;
  post_id: string;
  last_scraped_at: string;
  next_scrape_at: string | null;
  scrape_pass_count: number;
  /** Last time we kicked off a per-post comment scrape worker. P2+ only. */
  last_comment_scrape_at: string | null;
}

// Stable id strategy:
//   1. If we have Meta's selected_item_id (only present after the monitor
//      has clicked into the post detail), use that directly. It's globally
//      unique within Instagram and identical across scrape passes.
//   2. Otherwise fall back to a sha256 hash of (cleaned media URL +
//      posted_at_utime + caption[:60]). Used only when we have no detail
//      scrape yet — rare with the new flow that drops the list-snapshot
//      WS push entirely.
export function computePostId(input: {
  meta_post_id?: string | null;
  media_url?: string | null;
  posted_at_utime?: number | null;
  caption: string;
}): string {
  if (input.meta_post_id !== undefined && input.meta_post_id !== null && input.meta_post_id.length > 0) {
    return "post_" + input.meta_post_id;
  }
  const cleanedMedia = (input.media_url ?? "").split("?")[0] ?? "";
  const seed = `${cleanedMedia}|${input.posted_at_utime ?? ""}|${input.caption.slice(0, 60)}`;
  const hash = createHash("sha256").update(seed).digest("hex");
  return "post_" + hash.slice(0, 16);
}

export async function readPostMetadata(
  avatarName: string,
  platform: string,
  postId: string,
): Promise<PostMetadata | null> {
  const path = postMetadataPath(avatarName, platform, postId);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(await readFile(path, "utf8")) as PostMetadata;
  } catch {
    return null;
  }
}

export async function writePostMetadata(
  avatarName: string,
  platform: string,
  meta: PostMetadata,
): Promise<void> {
  const path = postMetadataPath(avatarName, platform, meta.post_id);
  await mkdir(dirname(path), { recursive: true });
  await atomicWrite(path, JSON.stringify(meta, null, 2) + "\n");
}

export async function readPostState(
  avatarName: string,
  platform: string,
  postId: string,
): Promise<PostState | null> {
  const path = postStatePath(avatarName, platform, postId);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(await readFile(path, "utf8")) as PostState;
  } catch {
    return null;
  }
}

export async function writePostState(avatarName: string, platform: string, state: PostState): Promise<void> {
  const path = postStatePath(avatarName, platform, state.post_id);
  await mkdir(dirname(path), { recursive: true });
  await atomicWrite(path, JSON.stringify(state, null, 2) + "\n");
}

export async function readPostContext(avatarName: string, platform: string, postId: string): Promise<string> {
  const path = postContextPath(avatarName, platform, postId);
  if (!existsSync(path)) return "";
  return readFile(path, "utf8");
}

export async function writePostContext(
  avatarName: string,
  platform: string,
  postId: string,
  body: string,
): Promise<void> {
  const path = postContextPath(avatarName, platform, postId);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body, "utf8");
}

// Upsert helper used by the WS post_snapshot handler. Returns the merged
// metadata (so the server can decide whether to also push a stats_history
// row). Caller is responsible for the SQLite mirror.
export interface UpsertPostInput {
  platform: string;
  /** Meta's selected_item_id — when set, becomes the post_id directly. */
  meta_post_id?: string | null;
  post_url?: string | null;
  media_url?: string | null;
  thumbnail_url?: string | null;
  media_type?: PostMediaType;
  caption: string;
  /** When set, overrides operator-facing account handle (e.g. "_sasaki.rin"). */
  owner_handle?: string | null;
  likes_count: number;
  comments_count: number;
  posted_at_text: string;
  posted_at_iso?: string | null;
  posted_at_utime?: number | null;
}

export async function upsertPost(
  avatarName: string,
  input: UpsertPostInput,
): Promise<{ meta: PostMetadata; created: boolean }> {
  const postId = computePostId({
    meta_post_id: input.meta_post_id ?? null,
    media_url: input.media_url ?? null,
    posted_at_utime: input.posted_at_utime ?? null,
    caption: input.caption,
  });
  const now = new Date().toISOString();
  const existing = await readPostMetadata(avatarName, input.platform, postId);
  // Prefer a non-"Instagram video" caption from the right-pane scrape over
  // an older header-derived one. The boolean-OR keeps the previous value if
  // the new input is empty.
  const newCaption = input.caption || existing?.caption || "";
  const meta: PostMetadata = {
    schema_version: 1,
    post_id: postId,
    platform: input.platform,
    post_url: input.post_url ?? existing?.post_url ?? null,
    media_url: input.media_url ?? existing?.media_url ?? null,
    thumbnail_url: input.thumbnail_url ?? existing?.thumbnail_url ?? null,
    media_type: input.media_type ?? existing?.media_type ?? "unknown",
    caption:
      newCaption !== "Instagram video" && newCaption !== ""
        ? newCaption
        : existing?.caption && existing.caption !== "Instagram video"
          ? existing.caption
          : newCaption,
    likes_count: input.likes_count,
    comments_count: input.comments_count,
    posted_at_text: input.posted_at_text || existing?.posted_at_text || "",
    posted_at_iso: input.posted_at_iso ?? existing?.posted_at_iso ?? null,
    posted_at_utime: input.posted_at_utime ?? existing?.posted_at_utime ?? null,
    first_scraped_at: existing?.first_scraped_at ?? now,
    last_scraped_at: now,
  };
  await writePostMetadata(avatarName, input.platform, meta);
  return { meta, created: existing === null };
}

// Walks the per-avatar posts/ directory and returns the metadata of every
// post we've ever scraped. Used by GET /:n/posts when SQLite isn't the
// primary source (e.g. fresh boot before reindex).
export async function listPosts(avatarName: string, platform: string): Promise<PostMetadata[]> {
  const dir = platformPostsDir(avatarName, platform);
  if (!existsSync(dir)) return [];
  const { readdir } = await import("node:fs/promises");
  const out: PostMetadata[] = [];
  const ents = await readdir(dir, { withFileTypes: true });
  for (const e of ents) {
    if (!e.isDirectory()) continue;
    const meta = await readPostMetadata(avatarName, platform, e.name);
    if (meta) out.push(meta);
  }
  out.sort((a, b) => (b.posted_at_utime ?? 0) - (a.posted_at_utime ?? 0));
  return out;
}
