// apps/server/src/routes/comments-list.ts
// Flat list of every Instagram comment we've scraped, across every post.
// Used by the /comments dashboard route — the "show me what came in"
// overview the operator goes to first. Joins comment_index with post_index
// so each row carries the post thumbnail + caption snippet for context.

import { Hono } from "hono";
import { getIdentityDb } from "@personae/persona";

export const commentsList = new Hono<{ Variables: { avatarName: string } }>();

interface FlatCommentRow {
  comment_id: string;
  post_id: string;
  meta_post_id: string | null;
  commenter_handle: string;
  person_id: string | null;
  utime: number;
  text_preview: string | null;
  likes_count: number;
  status: string;
  first_seen_at: string;
  last_seen_at: string;
  post_caption: string | null;
  post_thumbnail_url: string | null;
  post_media_url: string | null;
  post_media_type: string | null;
}

commentsList.get("/", async (c) => {
  const name = c.get("avatarName");
  const limitStr = c.req.query("limit");
  const limit = limitStr ? Math.min(500, Math.max(1, parseInt(limitStr, 10) || 200)) : 200;
  const statusFilter = c.req.query("status"); // optional: "pending" | "replied" | "dismissed" | "skipped"

  const db = getIdentityDb();
  if (!db) return c.json([]);

  const baseSql = `
    SELECT c.comment_id, c.post_id, c.commenter_handle, c.person_id,
           c.utime, c.text_preview, c.likes_count, c.status,
           c.first_seen_at, c.last_seen_at,
           p.meta_post_id AS meta_post_id,
           p.caption AS post_caption,
           p.thumbnail_url AS post_thumbnail_url,
           p.media_url AS post_media_url,
           p.media_type AS post_media_type
    FROM comment_index c
    LEFT JOIN post_index p ON p.post_id = c.post_id
    WHERE c.avatar_id = ?
  `;
  const sql =
    statusFilter !== undefined
      ? baseSql + " AND c.status = ? ORDER BY c.utime DESC LIMIT ?"
      : baseSql + " ORDER BY c.utime DESC LIMIT ?";
  const rows =
    statusFilter !== undefined
      ? (db.prepare(sql).all(name, statusFilter, limit) as FlatCommentRow[])
      : (db.prepare(sql).all(name, limit) as FlatCommentRow[]);
  return c.json(rows);
});
