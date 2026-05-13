// apps/server/src/routes/playground.ts
// Operator-facing playground endpoint. Given a person_id and an ephemeral
// conversation history, returns the AI's next reply along with the exact
// prompt that produced it (for debugging / transparency). Stateless — no
// persisted side effects.

import { Hono } from "hono";
import { generatePlaygroundReply, type PlaygroundTurn } from "../playground-replier.js";

export const playground = new Hono<{ Variables: { avatarName: string } }>();

interface PlaygroundReplyBody {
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

playground.post("/reply", async (c) => {
  const name = c.get("avatarName");
  const body = (await c.req.json()) as PlaygroundReplyBody;
  if (typeof body.person_id !== "string" || body.person_id.length === 0) {
    return c.json({ error: "person_id required" }, 400);
  }
  if (!Array.isArray(body.messages)) {
    return c.json({ error: "messages must be an array" }, 400);
  }
  const messages: PlaygroundTurn[] = [];
  for (const m of body.messages) {
    if (!isValidTurn(m)) return c.json({ error: "invalid message in array" }, 400);
    messages.push(m);
  }
  try {
    const result = await generatePlaygroundReply(name, body.person_id, messages);
    return c.json(result);
  } catch (e) {
    return c.json({ error: String(e instanceof Error ? e.message : e) }, 500);
  }
});
