// apps/server/src/routes/playground.ts
// Three endpoints:
//   POST /reply       — single-reply (legacy + simple use case)
//   POST /candidates  — 5-candidate generator with 5 distinct style lenses
//   POST /pick        — operator picks one, logs LearningEvent, fires rule proposer

import { Hono } from "hono";
import { appendLearningEvent } from "@personae/persona";
import { generatePlaygroundReply, type PlaygroundTurn } from "../playground-replier.js";
import { generateCandidates, type ReplyCandidate } from "../candidate-replier.js";
import { proposeRulesFromPick } from "../rule-proposer.js";
import { warn } from "../log.js";

export const playground = new Hono<{ Variables: { avatarName: string } }>();

interface ReplyBody {
  person_id?: unknown;
  messages?: unknown;
}

function isValidTurn(value: unknown): value is PlaygroundTurn {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  if (obj.role !== "user" && obj.role !== "assistant") return false;
  if (typeof obj.text !== "string") return false;
  return true;
}

function parseMessages(value: unknown): PlaygroundTurn[] | null {
  if (!Array.isArray(value)) return null;
  const out: PlaygroundTurn[] = [];
  for (const m of value) {
    if (!isValidTurn(m)) return null;
    out.push(m);
  }
  return out;
}

playground.post("/reply", async (c) => {
  const name = c.get("avatarName");
  const body = (await c.req.json()) as ReplyBody;
  if (typeof body.person_id !== "string" || body.person_id.length === 0) {
    return c.json({ error: "person_id required" }, 400);
  }
  const messages = parseMessages(body.messages);
  if (messages === null) return c.json({ error: "messages must be PlaygroundTurn[]" }, 400);
  try {
    const result = await generatePlaygroundReply(name, body.person_id, messages);
    return c.json(result);
  } catch (e) {
    return c.json({ error: String(e instanceof Error ? e.message : e) }, 500);
  }
});

playground.post("/candidates", async (c) => {
  const name = c.get("avatarName");
  const body = (await c.req.json()) as ReplyBody;
  if (typeof body.person_id !== "string" || body.person_id.length === 0) {
    return c.json({ error: "person_id required" }, 400);
  }
  const messages = parseMessages(body.messages);
  if (messages === null) return c.json({ error: "messages must be PlaygroundTurn[]" }, 400);
  try {
    const candidates = await generateCandidates({
      avatarName: name,
      personId: body.person_id,
      session: messages,
    });
    return c.json({ candidates });
  } catch (e) {
    return c.json({ error: String(e instanceof Error ? e.message : e) }, 500);
  }
});

interface PickBody {
  person_id?: unknown;
  candidates?: unknown;
  picked_index?: unknown;
  remark?: unknown;
  fan_message?: unknown;
  picked_prompt?: unknown;
}

function parseCandidates(value: unknown): ReplyCandidate[] | null {
  if (!Array.isArray(value)) return null;
  const out: ReplyCandidate[] = [];
  for (const c of value) {
    if (typeof c !== "object" || c === null) return null;
    const obj = c as Record<string, unknown>;
    if (typeof obj.lens !== "string" || typeof obj.text !== "string" || typeof obj.prompt !== "string") {
      return null;
    }
    const entry: ReplyCandidate = {
      lens: obj.lens as ReplyCandidate["lens"],
      text: obj.text,
      prompt: obj.prompt,
    };
    if (typeof obj.error === "string") entry.error = obj.error;
    out.push(entry);
  }
  return out;
}

playground.post("/pick", async (c) => {
  const name = c.get("avatarName");
  const body = (await c.req.json()) as PickBody;
  const personId = typeof body.person_id === "string" && body.person_id.length > 0 ? body.person_id : null;
  const candidates = parseCandidates(body.candidates);
  if (candidates === null) return c.json({ error: "candidates must be ReplyCandidate[]" }, 400);
  if (
    typeof body.picked_index !== "number" ||
    body.picked_index < 0 ||
    body.picked_index >= candidates.length
  ) {
    return c.json({ error: "picked_index out of range" }, 400);
  }
  const remark = typeof body.remark === "string" ? body.remark : "";
  const fanMessage = typeof body.fan_message === "string" ? body.fan_message : undefined;
  const pickedPrompt =
    typeof body.picked_prompt === "string" ? body.picked_prompt : candidates[body.picked_index]?.prompt;

  const event = await appendLearningEvent(name, {
    kind: "playground_pick",
    person_id: personId,
    candidates: candidates.map((cnd) => ({ lens: cnd.lens, text: cnd.text })),
    picked_index: body.picked_index,
    remark,
    ...(pickedPrompt !== undefined ? { picked_prompt: pickedPrompt } : {}),
    ...(fanMessage !== undefined ? { fan_message: fanMessage } : {}),
  });

  // Fire-and-forget rule proposer — non-blocking. Operator sees confirmation
  // immediately; new pending rules appear in /rules on next refresh.
  void proposeRulesFromPick(event).catch((e) =>
    warn("rule_proposer.failed", { err: String(e instanceof Error ? e.message : e) }),
  );

  return c.json({ ok: true, logged_at: event.ts });
});
