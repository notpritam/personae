// apps/server/src/routes/approvals.ts
// Operator pending-reply queue. Each inbound DM (when auto_reply is off)
// stages 5 candidate replies; the operator picks one here. Pick flow:
//   1. mark approval row status=sent + picked_index + remark
//   2. append the picked reply to chat.jsonl
//   3. push outbound to the extension via injected sender
//   4. append LearningEvent (kind=approvals_pick) → fires rule-proposer
//      so the approvals path feeds the same training loop as playground

import { Hono } from "hono";
import {
  appendLearningEvent,
  appendMessage,
  dismissApproval,
  getApproval,
  listApprovals,
  markApprovalPicked,
  type ApprovalRow,
} from "@personae/persona";
import type { Platform } from "@personae/types";
import type { OutboundReplyMsg } from "@personae/extension-bridge";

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
    };
    if (typeof body.picked_index !== "number") {
      return c.json({ error: "picked_index must be a number" }, 400);
    }
    const remark = typeof body.remark === "string" ? body.remark : "";

    const before = await getApproval(name, id);
    if (!before) return c.json({ error: "not found" }, 404);
    if (before.status !== "pending") return c.json({ error: `already ${before.status}` }, 409);

    const picked = before.candidates[body.picked_index];
    if (!picked || picked.error !== undefined || picked.text.length === 0) {
      return c.json({ error: "picked candidate is empty / errored" }, 400);
    }

    const row = await markApprovalPicked(name, id, body.picked_index, remark);
    if (!row) return c.json({ error: "pick failed" }, 500);

    // Mirror the picked text into chat.jsonl + push outbound to the extension.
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
      } else {
        warn("approvals.platform_not_bridgeable", { platform: row.platform });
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
