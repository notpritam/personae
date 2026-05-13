// packages/persona/src/approvals.ts
// File-backed pending-approval queue per avatar. When auto_reply is off,
// every inbound DM stages 5 candidate replies here, status=pending, until
// the operator picks one in the dashboard. Picked rows mutate in-place
// (status=sent, picked_index, picked_at, remark) so the file is also a
// permanent audit log.
//
// Storage: avatars/<n>/approvals.jsonl, one JSON entry per line. We
// rewrite the whole file on any mutation — fine while N is bounded by
// inbound DM volume and operator throughput (low double digits).

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { atomicWrite } from "./atomic-write.js";
import { avatarDir } from "./workspace.js";

export type ApprovalKind = "dm_reply" | "comment_reply";
export type ApprovalStatus = "pending" | "sent" | "dismissed";

export interface ApprovalCandidate {
  lens: string;
  /** Joined preview of all messages — primary display field. For single-
   *  message replies this is the entire content. For multi-message replies
   *  it's a "\n\n"-joined preview while `messages` carries the actual
   *  sendable list. Kept always-present for backwards compatibility. */
  text: string;
  /** When set, the candidate is a burst of multiple short messages that
   *  should be sent one-by-one with a small human-feel delay between each.
   *  When unset, `text` is sent as a single message. */
  messages?: string[];
  prompt: string;
  error?: string;
}

export interface ApprovalRow {
  id: string;
  kind: ApprovalKind;
  platform: string;
  /** Resolved fan, when known at enqueue time. Null when we haven't created
   *  a person record yet (rare — the ig-handler always creates one first). */
  person_id: string | null;
  sender_handle: string;
  participant: string;
  inbound_excerpt: string;
  thread_url?: string;
  /** Only set for kind=comment_reply. References the post and the comment
   *  being replied to so the UI can hang per-comment state off this row. */
  post_id?: string;
  comment_id?: string;
  created_at: string;
  candidates: ApprovalCandidate[];
  status: ApprovalStatus;
  picked_index?: number;
  picked_at?: string;
  remark?: string;
  error?: string;
}

function approvalsPath(avatarName: string): string {
  return join(avatarDir(avatarName), "approvals.jsonl");
}

function rowId(): string {
  return "ap_" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4);
}

async function readAll(avatarName: string): Promise<ApprovalRow[]> {
  const path = approvalsPath(avatarName);
  if (!existsSync(path)) return [];
  const raw = await readFile(path, "utf8");
  const out: ApprovalRow[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      out.push(JSON.parse(trimmed) as ApprovalRow);
    } catch {
      // skip corrupt
    }
  }
  return out;
}

async function writeAll(avatarName: string, rows: ApprovalRow[]): Promise<void> {
  const path = approvalsPath(avatarName);
  await mkdir(dirname(path), { recursive: true });
  const body = rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length > 0 ? "\n" : "");
  await atomicWrite(path, body);
}

export interface EnqueueApprovalInput {
  platform: string;
  person_id: string | null;
  sender_handle: string;
  participant: string;
  inbound_excerpt: string;
  thread_url?: string;
  candidates: ApprovalCandidate[];
  kind?: ApprovalKind; // defaults to "dm_reply" for backwards compat
  post_id?: string;
  comment_id?: string;
}

export async function enqueueApproval(avatarName: string, input: EnqueueApprovalInput): Promise<ApprovalRow> {
  const row: ApprovalRow = {
    id: rowId(),
    kind: input.kind ?? "dm_reply",
    platform: input.platform,
    person_id: input.person_id,
    sender_handle: input.sender_handle,
    participant: input.participant,
    inbound_excerpt: input.inbound_excerpt,
    ...(input.thread_url !== undefined ? { thread_url: input.thread_url } : {}),
    ...(input.post_id !== undefined ? { post_id: input.post_id } : {}),
    ...(input.comment_id !== undefined ? { comment_id: input.comment_id } : {}),
    created_at: new Date().toISOString(),
    candidates: input.candidates,
    status: "pending",
  };
  // Append-only at the JSONL level. We could just append a single line, but
  // we'd lose the atomic-write guarantee. Read-mutate-write is fine here.
  const path = approvalsPath(avatarName);
  await mkdir(dirname(path), { recursive: true });
  const existing = existsSync(path) ? await readFile(path, "utf8") : "";
  const next = existing + JSON.stringify(row) + "\n";
  await writeFile(path, next, "utf8");
  return row;
}

export async function listApprovals(
  avatarName: string,
  opts: { all?: boolean } = {},
): Promise<ApprovalRow[]> {
  const rows = await readAll(avatarName);
  // Most recent first.
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
  if (opts.all === true) return rows;
  return rows.filter((r) => r.status === "pending");
}

export async function getApproval(avatarName: string, id: string): Promise<ApprovalRow | null> {
  const rows = await readAll(avatarName);
  return rows.find((r) => r.id === id) ?? null;
}

export async function markApprovalPicked(
  avatarName: string,
  id: string,
  pickedIndex: number,
  remark: string,
): Promise<ApprovalRow | null> {
  const rows = await readAll(avatarName);
  const idx = rows.findIndex((r) => r.id === id);
  if (idx === -1) return null;
  const row = rows[idx]!;
  if (row.status !== "pending") return row;
  if (pickedIndex < 0 || pickedIndex >= row.candidates.length) return null;
  const updated: ApprovalRow = {
    ...row,
    status: "sent",
    picked_index: pickedIndex,
    picked_at: new Date().toISOString(),
    remark,
  };
  rows[idx] = updated;
  await writeAll(avatarName, rows);
  return updated;
}

// Returns true if a row with status=pending already exists for the given
// (platform, handle). Lets callers avoid double-enqueueing when reactive
// triggers fire faster than the operator can pick.
export async function hasPendingForHandle(
  avatarName: string,
  platform: string,
  senderHandle: string,
): Promise<boolean> {
  const rows = await readAll(avatarName);
  return rows.some(
    (r) => r.status === "pending" && r.platform === platform && r.sender_handle === senderHandle,
  );
}

export async function dismissApproval(avatarName: string, id: string): Promise<ApprovalRow | null> {
  const rows = await readAll(avatarName);
  const idx = rows.findIndex((r) => r.id === id);
  if (idx === -1) return null;
  const row = rows[idx]!;
  if (row.status !== "pending") return row;
  const updated: ApprovalRow = { ...row, status: "dismissed" };
  rows[idx] = updated;
  await writeAll(avatarName, rows);
  return updated;
}
