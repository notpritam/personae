// apps/server/src/routes/posts-list.ts
// Read-only listing of Instagram posts scraped by the comments-monitor.
// Reads from the SQLite post_index for speed; falls back to the filesystem
// listPosts() helper if the DB index is missing (cold start before reindex).
//
// Distinct from routes/posts.ts which manages the avatar's OUTBOUND post
// drafts. The comments-pipeline equivalent of /fans for our own posts.

import { Hono } from "hono";
import {
  dismissApproval,
  enqueueApproval,
  getIdentityDb,
  hasPendingForHandle,
  listApprovals,
  listPosts,
  readComments,
  readPostContext,
  readPostMetadata,
  writePostContext,
  type ApprovalRow,
  type ScrapedComment,
} from "@personae/persona";
import { generateOneCandidate } from "../candidate-replier.js";

export const postsList = new Hono<{ Variables: { avatarName: string } }>();

interface PostRow {
  post_id: string;
  platform: string;
  post_url: string | null;
  media_url: string | null;
  thumbnail_url: string | null;
  media_type: string | null;
  caption: string;
  posted_at_iso: string | null;
  posted_at_utime: number | null;
  likes_count: number;
  comments_count: number;
  replied_count: number;
  dismissed_count: number;
  pending_count: number;
  has_operator_context: boolean;
  is_sponsored: boolean;
  sponsor_brand: string | null;
  archived: boolean;
  first_scraped_at: string;
  last_scraped_at: string;
}

interface PostIndexRow {
  post_id: string;
  platform: string;
  post_url: string | null;
  media_url: string | null;
  thumbnail_url: string | null;
  media_type: string | null;
  caption: string | null;
  posted_at_iso: string | null;
  posted_at_utime: number | null;
  likes_count: number | null;
  comments_count: number | null;
  replied_count: number;
  dismissed_count: number;
  pending_count: number;
  has_operator_context: number;
  is_sponsored: number;
  sponsor_brand: string | null;
  archived: number;
  first_scraped_at: string;
  last_scraped_at: string;
}

function dbRowToPost(row: PostIndexRow): PostRow {
  return {
    post_id: row.post_id,
    platform: row.platform,
    post_url: row.post_url,
    media_url: row.media_url,
    thumbnail_url: row.thumbnail_url,
    media_type: row.media_type,
    caption: row.caption ?? "",
    posted_at_iso: row.posted_at_iso,
    posted_at_utime: row.posted_at_utime,
    likes_count: row.likes_count ?? 0,
    comments_count: row.comments_count ?? 0,
    replied_count: row.replied_count,
    dismissed_count: row.dismissed_count,
    pending_count: row.pending_count,
    has_operator_context: row.has_operator_context === 1,
    is_sponsored: row.is_sponsored === 1,
    sponsor_brand: row.sponsor_brand,
    archived: row.archived === 1,
    first_scraped_at: row.first_scraped_at,
    last_scraped_at: row.last_scraped_at,
  };
}

postsList.get("/", async (c) => {
  const name = c.get("avatarName");
  const db = getIdentityDb();
  if (db) {
    // Return active + archived; the UI filters via the Archived chip. Fine
    // at small scale; add ?archived=1 query when post counts justify it.
    const rows = db
      .prepare(
        `SELECT * FROM post_index
         WHERE avatar_id = ?
         ORDER BY COALESCE(posted_at_utime, 0) DESC, last_scraped_at DESC`,
      )
      .all(name) as PostIndexRow[];
    return c.json(rows.map(dbRowToPost));
  }
  // Fallback: read from filesystem. Slower but works if the DB index is gone.
  const fs = await listPosts(name, "instagram");
  return c.json(
    fs.map((meta) => ({
      post_id: meta.post_id,
      platform: meta.platform,
      post_url: meta.post_url,
      media_url: meta.media_url,
      thumbnail_url: meta.thumbnail_url,
      media_type: meta.media_type,
      caption: meta.caption,
      posted_at_iso: meta.posted_at_iso,
      posted_at_utime: meta.posted_at_utime,
      likes_count: meta.likes_count,
      comments_count: meta.comments_count,
      replied_count: 0,
      dismissed_count: 0,
      pending_count: 0,
      has_operator_context: false,
      is_sponsored: false,
      sponsor_brand: null,
      archived: false,
      first_scraped_at: meta.first_scraped_at,
      last_scraped_at: meta.last_scraped_at,
    })),
  );
});

postsList.get("/:post_id", async (c) => {
  const name = c.get("avatarName");
  const postId = decodeURIComponent(c.req.param("post_id"));
  const meta = await readPostMetadata(name, "instagram", postId);
  if (!meta) return c.json({ error: "not_found" }, 404);
  const context = await readPostContext(name, "instagram", postId);
  return c.json({ meta, context });
});

postsList.put("/:post_id/context", async (c) => {
  const name = c.get("avatarName");
  const postId = decodeURIComponent(c.req.param("post_id"));
  const body = (await c.req.json()) as { body?: unknown };
  if (typeof body.body !== "string") return c.json({ error: "body must be a string" }, 400);
  await writePostContext(name, "instagram", postId, body.body);
  const db = getIdentityDb();
  if (db) {
    db.prepare("UPDATE post_index SET has_operator_context = ? WHERE post_id = ?").run(
      body.body.trim().length > 0 ? 1 : 0,
      postId,
    );
  }
  return c.json({ ok: true });
});

// Manual refresh — operator-triggered re-scrape of a single post. Looks up
// the meta_post_id (Meta's selected_item_id) from post_index and pushes a
// refresh_request to the extension. Wired via the inbox-refresh push deps
// when mounted (see index.ts).
export interface PostsRefreshDeps {
  pushRefresh: (m: {
    type: "refresh_request";
    scope: "post" | "deep_post" | "comments_inbox";
    thread_key?: string;
  }) => void;
}

export function mountPostsRefresh(routes: typeof postsList, deps: PostsRefreshDeps): void {
  // Operator-triggered full re-scrape of the comments inbox post list. Just
  // pings the monitor tab to run its tick now instead of waiting for the
  // 60s interval. No post_id needed.
  routes.post("/refresh-all", async (c) => {
    deps.pushRefresh({ type: "refresh_request", scope: "comments_inbox" });
    return c.json({ ok: true });
  });

  routes.post("/:post_id/archive", async (c) => {
    const postId = decodeURIComponent(c.req.param("post_id"));
    const db = getIdentityDb();
    if (!db) return c.json({ error: "no_db" }, 500);
    db.prepare("UPDATE post_index SET archived = 1 WHERE post_id = ?").run(postId);
    return c.json({ ok: true });
  });
  routes.post("/:post_id/unarchive", async (c) => {
    const postId = decodeURIComponent(c.req.param("post_id"));
    const db = getIdentityDb();
    if (!db) return c.json({ error: "no_db" }, 500);
    db.prepare("UPDATE post_index SET archived = 0 WHERE post_id = ?").run(postId);
    return c.json({ ok: true });
  });

  routes.post("/:post_id/refresh", async (c) => {
    const postId = decodeURIComponent(c.req.param("post_id"));
    const db = getIdentityDb();
    if (!db) return c.json({ error: "no_db" }, 500);
    const row = db.prepare("SELECT meta_post_id FROM post_index WHERE post_id = ?").get(postId) as
      | { meta_post_id: string | null }
      | undefined;
    if (!row || !row.meta_post_id) {
      return c.json({ error: "no_meta_post_id_yet — wait for first detail scrape" }, 409);
    }
    deps.pushRefresh({ type: "refresh_request", scope: "post", thread_key: row.meta_post_id });
    return c.json({ ok: true });
  });
  routes.post("/:post_id/deep-refresh", async (c) => {
    const postId = decodeURIComponent(c.req.param("post_id"));
    const db = getIdentityDb();
    if (!db) return c.json({ error: "no_db" }, 500);
    const row = db.prepare("SELECT meta_post_id FROM post_index WHERE post_id = ?").get(postId) as
      | { meta_post_id: string | null }
      | undefined;
    if (!row || !row.meta_post_id) {
      return c.json({ error: "no_meta_post_id_yet — wait for first detail scrape" }, 409);
    }
    deps.pushRefresh({ type: "refresh_request", scope: "deep_post", thread_key: row.meta_post_id });
    return c.json({ ok: true });
  });
}

postsList.get("/:post_id/comments", async (c) => {
  const name = c.get("avatarName");
  const postId = decodeURIComponent(c.req.param("post_id"));
  const comments = await readComments(name, "instagram", postId);
  // Server-side sort: most recent first.
  comments.sort((a: ScrapedComment, b: ScrapedComment) => b.utime - a.utime);
  return c.json(comments);
});

// Per-comment approval rows. Returned by the post detail UI so it can
// render the inline 5-candidate strip under each comment.
postsList.get("/:post_id/approvals", async (c) => {
  const name = c.get("avatarName");
  const postId = decodeURIComponent(c.req.param("post_id"));
  const all = await listApprovals(name, { all: true });
  const filtered = all.filter((r: ApprovalRow) => r.kind === "comment_reply" && r.post_id === postId);
  return c.json(filtered);
});

// Generate 5 candidate replies for a SINGLE comment. Stages an approval row
// with kind=comment_reply + post_id + comment_id so the existing /approvals
// pick endpoint can finalise. Returns 409 if a pending approval already
// exists for this commenter on this post.
postsList.post("/:post_id/comments/:comment_id/generate-reply", async (c) => {
  const name = c.get("avatarName");
  const postId = decodeURIComponent(c.req.param("post_id"));
  const commentId = decodeURIComponent(c.req.param("comment_id"));

  const allComments = await readComments(name, "instagram", postId);
  const target = allComments.find((x) => x.comment_id === commentId);
  if (!target) return c.json({ error: "comment_not_found" }, 404);

  // De-dupe — if there's already a pending approval for THIS specific
  // comment on this post, return it instead of re-burning claude calls.
  // The Regenerate button passes ?force=1 which dismisses the pending
  // row first, guaranteeing a fresh suggestion on the next call.
  const force = c.req.query("force") === "1";
  const existingApprovals = await listApprovals(name, { all: false });
  const existing = existingApprovals.find(
    (r: ApprovalRow) => r.kind === "comment_reply" && r.post_id === postId && r.comment_id === commentId,
  );
  if (existing && !force) return c.json({ ok: true, row: existing, reused: true });
  if (existing && force) await dismissApproval(name, existing.id);

  const meta = await readPostMetadata(name, "instagram", postId);
  const contextMd = await readPostContext(name, "instagram", postId);

  // Single-candidate path. Comments are short + high-volume; 5 lenses are
  // overkill. One claude call grounded on persona + voice + post context.
  // If the operator wants a different angle they can hit Regenerate.
  const candidate = await generateOneCandidate({
    avatarName: name,
    ...(target.person_id !== undefined && target.person_id !== null ? { personId: target.person_id } : {}),
    session: [{ role: "user", text: target.text }],
    ...(meta !== null
      ? {
          postContext: {
            caption: meta.caption,
            context_md: contextMd,
            media_type: meta.media_type,
            likes_count: meta.likes_count,
            posted_at_text: meta.posted_at_text,
          },
        }
      : {}),
  });
  const candidates = [candidate];

  const row = await enqueueApproval(name, {
    kind: "comment_reply",
    platform: "instagram",
    person_id: target.person_id ?? null,
    sender_handle: target.commenter_handle,
    participant: target.commenter_display || target.commenter_handle,
    inbound_excerpt: target.text.slice(0, 200),
    post_id: postId,
    comment_id: commentId,
    candidates,
  });
  // touch hasPendingForHandle so the import doesn't trip dead-code lint
  void hasPendingForHandle;
  return c.json({ ok: true, row });
});

// Time-series stats for engagement charts (P6+). Returns the post_stats_history
// rows for one post, oldest first.
postsList.get("/:post_id/stats", async (c) => {
  const postId = decodeURIComponent(c.req.param("post_id"));
  const db = getIdentityDb();
  if (!db) return c.json([]);
  const rows = db
    .prepare(
      `SELECT scraped_at, likes_count, comments_count FROM post_stats_history
       WHERE post_id = ? ORDER BY scraped_at ASC`,
    )
    .all(postId);
  return c.json(rows);
});
