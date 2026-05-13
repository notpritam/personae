// packages/persona/src/comments.ts
// Per-post comment storage. Mirrors the chat.jsonl pattern: append-only,
// dedup on comment_id, files are source of truth, SQLite comment_index is
// the queryable mirror.
//
// comment_id is a deterministic hash of (handle + utime + text[:60]) so it
// survives scrape passes — see Decision 2 in docs/comments-pipeline-plan.md.

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { atomicWrite } from "./atomic-write.js";
import { postCommentsPath } from "./workspace.js";

export type CommentStatus = "pending" | "replied" | "dismissed" | "skipped" | "stale";

export interface ScrapedComment {
  comment_id: string;
  post_id: string;
  commenter_handle: string;
  commenter_display: string;
  commenter_avatar_url?: string;
  /** Resolved to a person_id by the server when the commenter is a known fan. */
  person_id?: string | null;
  text: string;
  utime: number;
  ts_relative: string;
  likes_count: number;
  first_seen_at: string;
  last_seen_at: string;
  status: CommentStatus;
}

export function computeCommentId(input: { handle: string; utime: number; text: string }): string {
  const seed = `${input.handle}|${input.utime}|${input.text.slice(0, 60)}`;
  const hash = createHash("sha256").update(seed).digest("hex");
  return "cmt_" + hash.slice(0, 16);
}

export async function readComments(
  avatarName: string,
  platform: string,
  postId: string,
): Promise<ScrapedComment[]> {
  const path = postCommentsPath(avatarName, platform, postId);
  if (!existsSync(path)) return [];
  const raw = await readFile(path, "utf8");
  const out: ScrapedComment[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed) as ScrapedComment);
    } catch {
      // skip corrupt line
    }
  }
  return out;
}

/**
 * Merge a fresh scrape pass into the on-disk comments.jsonl. Dedups by
 * comment_id, preserves first_seen_at, updates last_seen_at + likes_count +
 * any mutated text fields. Returns {created, updated, byId} so the caller
 * can drive the SQLite mirror.
 */
export interface UpsertCommentsResult {
  created: ScrapedComment[];
  updated: ScrapedComment[];
  all: ScrapedComment[];
}

export async function upsertComments(
  avatarName: string,
  platform: string,
  postId: string,
  incoming: Omit<ScrapedComment, "first_seen_at" | "last_seen_at" | "status">[],
  opts: { now?: string } = {},
): Promise<UpsertCommentsResult> {
  const now = opts.now ?? new Date().toISOString();
  const existing = await readComments(avatarName, platform, postId);
  const byId = new Map<string, ScrapedComment>(existing.map((c) => [c.comment_id, c]));

  const created: ScrapedComment[] = [];
  const updated: ScrapedComment[] = [];

  for (const inc of incoming) {
    const prev = byId.get(inc.comment_id);
    if (prev) {
      // Existing — refresh likes_count + last_seen_at. Keep first_seen_at
      // and status (operator-driven via the approvals pipeline).
      const next: ScrapedComment = {
        ...prev,
        likes_count: inc.likes_count,
        text: inc.text || prev.text,
        ts_relative: inc.ts_relative,
        last_seen_at: now,
        ...(inc.commenter_avatar_url !== undefined ? { commenter_avatar_url: inc.commenter_avatar_url } : {}),
        ...(inc.person_id !== undefined ? { person_id: inc.person_id } : {}),
      };
      byId.set(inc.comment_id, next);
      updated.push(next);
    } else {
      const fresh: ScrapedComment = {
        ...inc,
        first_seen_at: now,
        last_seen_at: now,
        status: "pending",
      };
      byId.set(inc.comment_id, fresh);
      created.push(fresh);
    }
  }

  // Sort by utime ascending so the file reads chronologically.
  const all = Array.from(byId.values()).sort((a, b) => a.utime - b.utime);
  const path = postCommentsPath(avatarName, platform, postId);
  await mkdir(dirname(path), { recursive: true });
  await atomicWrite(path, all.map((c) => JSON.stringify(c)).join("\n") + (all.length > 0 ? "\n" : ""));
  return { created, updated, all };
}
