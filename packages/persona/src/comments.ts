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
import { personCommentsPath, postCommentsPath } from "./workspace.js";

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
  /** Our outbound reply (when the operator has picked one). Stored on the
   *  comment row itself so comments.jsonl is a self-contained audit log
   *  per post — operator can grep one file and see what was said + what
   *  we replied + when. */
  our_reply?: {
    text: string;
    replied_at: string;
    approval_id: string;
    /** Multi-message bursts — when split into multiple sends. */
    messages?: string[];
  };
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

/**
 * Mirror a list of comments into each commenter's per-person
 * people/<id>/comments.jsonl so the fan profile carries an audit of
 * everything they've said + how we replied. Dedups by comment_id. Only
 * comments with a resolved person_id are mirrored.
 */
export async function syncCommentsToPersonFiles(
  avatarName: string,
  comments: ScrapedComment[],
): Promise<void> {
  // Group by person_id
  const byPerson = new Map<string, ScrapedComment[]>();
  for (const c of comments) {
    if (c.person_id === undefined || c.person_id === null) continue;
    const arr = byPerson.get(c.person_id) ?? [];
    arr.push(c);
    byPerson.set(c.person_id, arr);
  }
  for (const [personId, incoming] of byPerson) {
    const path = personCommentsPath(avatarName, personId);
    await mkdir(dirname(path), { recursive: true });
    const existing = existsSync(path) ? await readFile(path, "utf8") : "";
    const byId = new Map<string, ScrapedComment>();
    for (const line of existing.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const c = JSON.parse(trimmed) as ScrapedComment;
        byId.set(c.comment_id, c);
      } catch {
        // skip corrupt
      }
    }
    for (const inc of incoming) {
      const prev = byId.get(inc.comment_id);
      // Preserve our_reply if the per-person file already has one — scrape
      // refresh from posts/ should never wipe an operator-recorded reply.
      byId.set(inc.comment_id, prev?.our_reply ? { ...inc, our_reply: prev.our_reply } : inc);
    }
    const all = Array.from(byId.values()).sort((a, b) => a.utime - b.utime);
    await atomicWrite(path, all.map((c) => JSON.stringify(c)).join("\n") + (all.length > 0 ? "\n" : ""));
  }
}

/**
 * Attach an operator reply to a specific comment in comments.jsonl and flip
 * its status to "replied". Idempotent — calling with the same comment_id
 * just overwrites our_reply.
 *
 * Comments.jsonl now carries the full audit trail: who said what, when, and
 * what we replied. The operator can `cat posts/<id>/comments.jsonl | jq` and
 * see the entire conversation per-post in one file.
 */
export async function recordCommentReply(
  avatarName: string,
  platform: string,
  postId: string,
  commentId: string,
  reply: {
    text: string;
    approval_id: string;
    messages?: string[];
    repliedAt?: string;
  },
): Promise<ScrapedComment | null> {
  const all = await readComments(avatarName, platform, postId);
  const idx = all.findIndex((c) => c.comment_id === commentId);
  if (idx === -1) return null;
  const repliedAt = reply.repliedAt ?? new Date().toISOString();
  const updated: ScrapedComment = {
    ...all[idx]!,
    status: "replied",
    our_reply: {
      text: reply.text,
      replied_at: repliedAt,
      approval_id: reply.approval_id,
      ...(reply.messages !== undefined ? { messages: reply.messages } : {}),
    },
  };
  all[idx] = updated;
  const path = postCommentsPath(avatarName, platform, postId);
  await mkdir(dirname(path), { recursive: true });
  await atomicWrite(path, all.map((c) => JSON.stringify(c)).join("\n") + (all.length > 0 ? "\n" : ""));

  // Mirror the reply into the commenter's per-fan comments.jsonl so the fan
  // record carries the conversation. Skipped when the comment isn't linked
  // to a known person — rare since the scrape pipeline always creates one.
  if (updated.person_id !== undefined && updated.person_id !== null) {
    await syncCommentsToPersonFiles(avatarName, [updated]);
  }
  return updated;
}
