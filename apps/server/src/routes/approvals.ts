// apps/server/src/routes/approvals.ts
// Operator pending-reply queue. Each inbound DM (when auto_reply is off)
// stages 5 candidate replies; the operator picks one here. Pick flow:
//   1. mark approval row status=sent + picked_index + remark
//   2. append the picked reply to chat.jsonl
//   3. push outbound to the extension via injected sender
//   4. append LearningEvent (kind=approvals_pick) → fires rule-proposer
//      so the approvals path feeds the same training loop as playground

import { Hono } from "hono";
import { readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  appendLearningEvent,
  appendMessage,
  avatarDir,
  dismissApproval,
  enqueueApproval,
  getApproval,
  getIdentityDb,
  hasPendingForHandle,
  listApprovals,
  markApprovalPicked,
  readChatTail,
  readProfile,
  recordCommentReply,
  resolveIdentity,
  type ApprovalRow,
} from "@personae/persona";
import { asPersonId, type Platform } from "@personae/types";
import type { OutboundCommentReplyMsg, OutboundReplyMsg } from "@personae/extension-bridge";
import { generateCandidates } from "../candidate-replier.js";
import { info } from "../log.js";

// The bridge only supports a subset of the wider Platform union (Instagram,
// Facebook, WhatsApp). Outbound messages destined for the extension MUST be
// narrowed; non-supported platforms fall through to a warn-and-skip.
type BridgePlatform = "instagram" | "facebook" | "whatsapp";
function asBridgePlatform(p: string): BridgePlatform | null {
  return p === "instagram" || p === "facebook" || p === "whatsapp" ? p : null;
}
import { proposeRulesFromPick } from "../rule-proposer.js";
import { warn } from "../log.js";

const MARKER = "​"; // zero-width space loop guard — same value as ig-handler

export interface ApprovalsRouteDeps {
  pushOutbound: (m: OutboundReplyMsg) => void;
  /** Optional — only needed for comment-reply approvals. When unset, picks
   *  on kind=comment_reply still flip the audit-log state but don't reach
   *  the extension (operator falls back to copy-paste). */
  pushCommentReply?: (m: OutboundCommentReplyMsg) => void;
}

export function makeApprovalsRoute(deps: ApprovalsRouteDeps): Hono<{ Variables: { avatarName: string } }> {
  const approvals = new Hono<{ Variables: { avatarName: string } }>();

  approvals.get("/", async (c) => {
    const name = c.get("avatarName");
    const all = c.req.query("all") === "1";
    const rows = await listApprovals(name, { all });
    // Map to the legacy UI contract for backwards compat — keeps the home
    // page "todo" counter working without changes. The new approvals UI
    // reads the full row shape.
    const compat = rows.map((r) => ({
      ...r,
      // legacy fields the old UI expected:
      proposed_text: r.candidates[0]?.text ?? "",
    }));
    return c.json(compat);
  });

  approvals.post("/:id/pick", async (c) => {
    const name = c.get("avatarName");
    const id = c.req.param("id");
    const body = (await c.req.json().catch(() => ({}))) as {
      picked_index?: unknown;
      remark?: unknown;
      mark_done?: unknown;
    };
    if (typeof body.picked_index !== "number") {
      return c.json({ error: "picked_index must be a number" }, 400);
    }
    const remark = typeof body.remark === "string" ? body.remark : "";
    const markDone = body.mark_done === true;

    const before = await getApproval(name, id);
    if (!before) return c.json({ error: "not found" }, 404);
    if (before.status !== "pending") return c.json({ error: `already ${before.status}` }, 409);

    const picked = before.candidates[body.picked_index];
    if (!picked || picked.error !== undefined || picked.text.length === 0) {
      return c.json({ error: "picked candidate is empty / errored" }, 400);
    }

    const row = await markApprovalPicked(name, id, body.picked_index, remark);
    if (!row) return c.json({ error: "pick failed" }, 500);

    // Two branches based on kind:
    //   • dm_reply  → write to chat.jsonl + push outbound_reply over WS so the
    //     extension types into the BS DM editor (existing flow).
    //   • comment_reply → update the comment row in comment_index +
    //     comments.jsonl so the post detail page reflects the reply. The
    //     extension-side comment-send path is P5 — for now the operator
    //     copy-pastes the reply text into BS manually.
    try {
      const messages =
        Array.isArray(picked.messages) && picked.messages.length > 1 ? picked.messages : [picked.text];

      if (row.kind === "comment_reply") {
        if (row.post_id && row.comment_id) {
          const repliedAt = new Date().toISOString();
          // Persist the reply onto comments.jsonl so the per-post file is
          // a complete audit log (their comment + our reply + when).
          await recordCommentReply(name, row.platform, row.post_id, row.comment_id, {
            text: picked.text,
            approval_id: row.id,
            repliedAt,
            ...(messages.length > 1 ? { messages } : {}),
          });
          const db = getIdentityDb();
          let metaPostId: string | null = null;
          let commentUtime: number | null = null;
          if (db) {
            db.prepare(
              `UPDATE comment_index SET status='replied', replied_at=?, approval_id=? WHERE comment_id=?`,
            ).run(repliedAt, row.id, row.comment_id);
            db.prepare(`UPDATE post_index SET replied_count = replied_count + 1 WHERE post_id = ?`).run(
              row.post_id,
            );
            const lookup = db
              .prepare(
                `SELECT p.meta_post_id, c.utime
                 FROM post_index p, comment_index c
                 WHERE p.post_id = ? AND c.comment_id = ?`,
              )
              .get(row.post_id, row.comment_id) as
              | { meta_post_id: string | null; utime: number | null }
              | undefined;
            metaPostId = lookup?.meta_post_id ?? null;
            commentUtime = lookup?.utime ?? null;
          }
          // Push to the extension so the comment-sender content script can
          // actually post the reply on Instagram. Operator can still
          // copy-paste manually if the extension isn't connected.
          if (deps.pushCommentReply && metaPostId !== null && commentUtime !== null) {
            deps.pushCommentReply({
              type: "outbound_comment_reply",
              meta_post_id: metaPostId,
              comment_id: row.comment_id,
              commenter_handle: row.sender_handle,
              comment_utime: commentUtime,
              text: picked.text,
              ...(messages.length > 1 ? { messages } : {}),
              marker: MARKER,
            });
          } else if (metaPostId === null || commentUtime === null) {
            warn("approvals.comment_reply_missing_meta", {
              row_id: row.id,
              has_post: metaPostId !== null,
              has_utime: commentUtime !== null,
            });
          }
        }
      } else {
        // DM path — existing behaviour.
        for (const m of messages) {
          await appendMessage(name, row.platform as Platform, row.sender_handle, {
            ts: new Date().toISOString(),
            dir: "out",
            text: m,
          });
        }
        const bridgePlatform = asBridgePlatform(row.platform);
        if (bridgePlatform !== null) {
          deps.pushOutbound({
            type: "outbound_reply",
            platform: bridgePlatform,
            thread_url: row.thread_url ?? "",
            sender_handle: row.sender_handle,
            text: picked.text,
            ...(messages.length > 1 ? { messages } : {}),
            ...(markDone ? { mark_done: true } : {}),
            marker: MARKER,
          });
        } else {
          warn("approvals.platform_not_bridgeable", { platform: row.platform });
        }
      }
    } catch (e) {
      warn("approvals.send_failed", { id, err: String(e instanceof Error ? e.message : e) });
    }

    // Log the LearningEvent + fire the rule-proposer asynchronously. This
    // mirrors the playground pick path so approvals are first-class training
    // events.
    const event = await appendLearningEvent(name, {
      kind: "approvals_pick",
      person_id: row.person_id,
      candidates: row.candidates.map((c2) => ({ lens: c2.lens, text: c2.text })),
      picked_index: body.picked_index,
      remark,
      fan_message: row.inbound_excerpt,
      ...(picked.prompt !== undefined ? { picked_prompt: picked.prompt } : {}),
    });
    void proposeRulesFromPick(event).catch((e) =>
      warn("approvals.proposer_failed", { err: String(e instanceof Error ? e.message : e) }),
    );

    return c.json({ ok: true, row });
  });

  // Backfill: walks every platforms/<p>/<h>/chat.jsonl, finds threads where
  // the last bubble is dir=in and there's no pending approval already, and
  // enqueues 5-candidate approval rows for them. Returns immediately with
  // {scanned, eligible}; generation runs in the background with a small
  // concurrency cap (3 threads × 5 lenses = 15 claude processes max).
  approvals.post("/backfill", async (c) => {
    const name = c.get("avatarName");
    const platformsRoot = join(avatarDir(name), "platforms");
    if (!existsSync(platformsRoot)) {
      return c.json({ scanned: 0, eligible: 0 });
    }

    interface Job {
      platform: string;
      handle: string;
      personId: string;
      participantName: string;
      lastText: string;
    }
    const eligible: Job[] = [];
    let scanned = 0;

    const platforms = await readdir(platformsRoot, { withFileTypes: true });
    for (const p of platforms) {
      if (!p.isDirectory()) continue;
      const platform = p.name;
      const platformDir = join(platformsRoot, platform);
      const handles = await readdir(platformDir, { withFileTypes: true });
      for (const h of handles) {
        if (!h.isDirectory()) continue;
        const handle = h.name;
        scanned++;
        try {
          const tail = await readChatTail(name, platform as Platform, handle, 1);
          const last = tail.at(-1);
          if (!last || last.dir !== "in") continue;
          if (await hasPendingForHandle(name, platform, handle)) continue;
          const personIdRaw = await resolveIdentity(name, platform as Platform, handle);
          if (personIdRaw === null) continue;
          const profile = await readProfile(name, asPersonId(personIdRaw));
          eligible.push({
            platform,
            handle,
            personId: personIdRaw,
            participantName: profile?.display_name ?? handle,
            lastText: last.text,
          });
        } catch {
          // skip unreadable threads
        }
      }
    }

    info("approvals.backfill_start", { scanned, eligible: eligible.length });

    // Kick off in background with a concurrency cap so we don't fork 50×5
    // claude processes at once. The dashboard's 10s poll picks up rows as
    // they land.
    void (async () => {
      const MAX_CONCURRENT = 3;
      let i = 0;
      const workers = Array.from({ length: MAX_CONCURRENT }, async () => {
        while (i < eligible.length) {
          const job = eligible[i++];
          if (!job) return;
          try {
            const candidates = await generateCandidates({
              avatarName: name,
              personId: job.personId,
            });
            await enqueueApproval(name, {
              platform: job.platform,
              person_id: job.personId,
              sender_handle: job.handle,
              participant: job.participantName,
              inbound_excerpt: job.lastText.length > 140 ? job.lastText.slice(0, 139) + "…" : job.lastText,
              candidates,
            });
          } catch (e) {
            info("approvals.backfill_job_failed", {
              handle: job.handle,
              err: String(e instanceof Error ? e.message : e),
            });
          }
        }
      });
      await Promise.all(workers);
      info("approvals.backfill_done", { eligible: eligible.length });
    })();

    return c.json({ scanned, eligible: eligible.length });
  });

  // Operator-triggered manual generation. Used from the inbox chat tab to
  // force-stage 5 candidates for a fan even when no inbound message just
  // arrived — e.g., operator wants to send something proactively and pick
  // from suggestions. Returns the enqueued row; the dashboard's 5s poll
  // will surface it shortly after.
  approvals.post("/generate", async (c) => {
    const name = c.get("avatarName");
    const body = (await c.req.json().catch(() => ({}))) as {
      platform?: unknown;
      handle?: unknown;
    };
    if (typeof body.platform !== "string" || body.platform.length === 0) {
      return c.json({ error: "platform required" }, 400);
    }
    if (typeof body.handle !== "string" || body.handle.length === 0) {
      return c.json({ error: "handle required" }, 400);
    }
    if (await hasPendingForHandle(name, body.platform, body.handle)) {
      return c.json({ error: "already_pending" }, 409);
    }
    const personIdRaw = await resolveIdentity(name, body.platform as Platform, body.handle);
    if (personIdRaw === null) {
      return c.json({ error: "fan not known to system" }, 404);
    }
    const profile = await readProfile(name, asPersonId(personIdRaw));
    try {
      const candidates = await generateCandidates({
        avatarName: name,
        personId: personIdRaw,
      });
      const row = await enqueueApproval(name, {
        platform: body.platform,
        person_id: personIdRaw,
        sender_handle: body.handle,
        participant: profile?.display_name ?? body.handle,
        inbound_excerpt: "(operator-triggered, no fresh inbound)",
        candidates,
      });
      info("approvals.generated_on_demand", {
        platform: body.platform,
        handle: body.handle,
        row_id: row.id,
      });
      return c.json({ ok: true, row });
    } catch (e) {
      return c.json({ error: String(e instanceof Error ? e.message : e) }, 500);
    }
  });

  approvals.post("/:id/dismiss", async (c) => {
    const name = c.get("avatarName");
    const id = c.req.param("id");
    const row = await dismissApproval(name, id);
    if (!row) return c.json({ error: "not found" }, 404);
    return c.json({ ok: true, row });
  });

  // Legacy single-text decide endpoint — kept so the OLD ApprovalCard
  // (which doesn't know about candidates) doesn't 500. Routes "approve"
  // through pick with picked_index=0; "reject" through dismiss.
  approvals.post("/:id/decide", async (c) => {
    const name = c.get("avatarName");
    const id = c.req.param("id");
    const body = (await c.req.json().catch(() => ({}))) as { decision?: unknown };
    if (body.decision === "approve") {
      const before = await getApproval(name, id);
      if (!before) return c.json({ error: "not found" }, 404);
      const row = await markApprovalPicked(name, id, 0, "");
      if (!row) return c.json({ error: "pick failed" }, 500);
      const picked = before.candidates[0];
      if (picked && picked.error === undefined && picked.text.length > 0) {
        try {
          await appendMessage(name, row.platform as Platform, row.sender_handle, {
            ts: new Date().toISOString(),
            dir: "out",
            text: picked.text,
          });
          const bridgePlatform = asBridgePlatform(row.platform);
          if (bridgePlatform !== null) {
            deps.pushOutbound({
              type: "outbound_reply",
              platform: bridgePlatform,
              thread_url: row.thread_url ?? "",
              sender_handle: row.sender_handle,
              text: picked.text,
              marker: MARKER,
            });
          }
        } catch (e) {
          warn("approvals.legacy_send_failed", { id, err: String(e) });
        }
      }
      return c.json({ ok: true, row });
    }
    if (body.decision === "reject") {
      const row = await dismissApproval(name, id);
      if (!row) return c.json({ error: "not found" }, 404);
      return c.json({ ok: true, row });
    }
    return c.json({ error: "decision must be approve|reject" }, 400);
  });

  return approvals;
}

export type { ApprovalRow };
