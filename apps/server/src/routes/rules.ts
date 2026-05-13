// apps/server/src/routes/rules.ts
// Pending-rule review queue. The rule-proposer writes draft rules to
// pending_rules.md after every operator pick; this route exposes them for
// the dashboard and applies approved rules to the relevant rule file:
//   - scope=avatar_voice   -> voice.md (AUTO block)
//   - scope=avatar_persona -> persona.md (AUTO block) via appendAutoBlock
//   - scope=fan_learned    -> people/<id>/learned.md (bullet list)

import { Hono } from "hono";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import {
  appendAvatarLearnedRule,
  appendFanLearned,
  atomicWrite,
  readLearningEvents,
  readPendingRules,
  voicePath,
  writePendingRules,
} from "@personae/persona";

export const rules = new Hono<{ Variables: { avatarName: string } }>();

interface PendingRule {
  id: string;
  scope: "avatar_voice" | "avatar_persona" | "fan_learned";
  confidence: "high" | "medium" | "low";
  created_at: string;
  source_pick_ts: string;
  person_id: string | null;
  status: "pending" | "approved" | "rejected";
  reasoning: string;
  rule_text: string;
}

// Parse pending_rules.md back into structured rules. Format is the same one
// rule-proposer.ts writes: `## RULE-<id>` with key-value bullets, then
// **Reasoning:** and **Rule:** paragraphs, separated by `---`.
export function parsePending(md: string): PendingRule[] {
  const blocks = md.split(/\n---\n+/);
  const out: PendingRule[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    const headerLine = lines.find((l) => l.startsWith("## RULE-"));
    if (!headerLine) continue;
    const id = headerLine.replace("## RULE-", "").trim();
    const get = (key: string): string | null => {
      const m = lines.find((l) => l.startsWith(`- ${key}:`));
      if (!m) return null;
      return m.slice(`- ${key}:`.length).trim();
    };
    const scope = get("scope");
    const confidence = get("confidence");
    const created_at = get("created_at") ?? "";
    const source_pick_ts = get("source_pick_ts") ?? "";
    const person_id = get("person_id");
    const status = get("status") ?? "pending";
    if (scope !== "avatar_voice" && scope !== "avatar_persona" && scope !== "fan_learned") continue;
    if (confidence !== "high" && confidence !== "medium" && confidence !== "low") continue;
    if (status !== "pending" && status !== "approved" && status !== "rejected") continue;

    const reasoningIdx = lines.findIndex((l) => l.startsWith("**Reasoning:**"));
    const ruleIdx = lines.findIndex((l) => l.startsWith("**Rule:**"));
    const reasoning = reasoningIdx === -1 ? "" : lines[reasoningIdx]!.replace("**Reasoning:**", "").trim();
    const rule_text = ruleIdx === -1 ? "" : lines[ruleIdx]!.replace("**Rule:**", "").trim();

    out.push({
      id,
      scope,
      confidence,
      created_at,
      source_pick_ts,
      person_id,
      status,
      reasoning,
      rule_text,
    });
  }
  return out;
}

function renderBlock(r: PendingRule): string {
  const personLine = r.person_id !== null ? `- person_id: ${r.person_id}\n` : "";
  return (
    [
      `## RULE-${r.id}`,
      `- scope: ${r.scope}`,
      `- confidence: ${r.confidence}`,
      `- created_at: ${r.created_at}`,
      `- source_pick_ts: ${r.source_pick_ts}`,
      personLine.trimEnd(),
      `- status: ${r.status}`,
      "",
      `**Reasoning:** ${r.reasoning}`,
      "",
      `**Rule:** ${r.rule_text}`,
      "",
      "---",
      "",
    ]
      .filter((s) => s !== "")
      .join("\n") + "\n"
  );
}

async function serializePending(avatar: string, list: PendingRule[]): Promise<void> {
  const body = list.map(renderBlock).join("");
  await writePendingRules(avatar, body);
}

rules.get("/", async (c) => {
  const name = c.get("avatarName");
  const md = await readPendingRules(name);
  const parsed = parsePending(md);
  // Most recent first.
  parsed.sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
  return c.json(parsed);
});

rules.get("/recent-picks", async (c) => {
  const name = c.get("avatarName");
  const events = await readLearningEvents(name, 20);
  events.reverse();
  return c.json(events);
});

interface ActOpts {
  rule_text?: unknown;
}

async function appendVoiceRule(avatar: string, ruleText: string): Promise<void> {
  // Voice rules append into the AUTO block of voice.md. We don't use the
  // persona-style AUTO/OPERATOR machinery here yet — voice.md is plain markdown
  // with a frontmatter header — so we just append as a bullet at the bottom.
  const path = voicePath(avatar);
  const existing = existsSync(path) ? await readFile(path, "utf8") : "";
  const next =
    existing.endsWith("\n") || existing.length === 0
      ? `${existing}- ${ruleText}\n`
      : `${existing}\n- ${ruleText}\n`;
  await atomicWrite(path, next);
}

rules.post("/:rule_id/approve", async (c) => {
  const name = c.get("avatarName");
  const ruleId = c.req.param("rule_id");
  const body = (await c.req.json().catch(() => ({}))) as ActOpts;

  const md = await readPendingRules(name);
  const list = parsePending(md);
  const target = list.find((r) => r.id === ruleId);
  if (!target) return c.json({ error: "rule not found" }, 404);
  if (target.status !== "pending") return c.json({ error: `already ${target.status}` }, 409);

  const text =
    typeof body.rule_text === "string" && body.rule_text.length > 0 ? body.rule_text : target.rule_text;

  if (target.scope === "avatar_voice") {
    await appendVoiceRule(name, text);
  } else if (target.scope === "fan_learned") {
    if (target.person_id === null) return c.json({ error: "fan_learned rule missing person_id" }, 500);
    await appendFanLearned(name, target.person_id, text);
  }
  // avatar_persona rules don't mutate persona.md (which is operator-curated);
  // they live exclusively in the avatar-level learned_rules.md, which the
  // reply prompt builder loads alongside persona.md.

  // Always persist into avatar-level learned_rules.md so there's a single
  // chronological audit trail of every approved rule, regardless of scope.
  await appendAvatarLearnedRule(name, `[${target.scope}] ${text}`);

  target.status = "approved";
  target.rule_text = text;
  await serializePending(name, list);
  return c.json({ ok: true, rule: target });
});

rules.post("/:rule_id/reject", async (c) => {
  const name = c.get("avatarName");
  const ruleId = c.req.param("rule_id");
  const md = await readPendingRules(name);
  const list = parsePending(md);
  const target = list.find((r) => r.id === ruleId);
  if (!target) return c.json({ error: "rule not found" }, 404);
  if (target.status !== "pending") return c.json({ error: `already ${target.status}` }, 409);
  target.status = "rejected";
  await serializePending(name, list);
  return c.json({ ok: true, rule: target });
});

rules.put("/:rule_id", async (c) => {
  const name = c.get("avatarName");
  const ruleId = c.req.param("rule_id");
  const body = (await c.req.json()) as ActOpts;
  if (typeof body.rule_text !== "string" || body.rule_text.length === 0) {
    return c.json({ error: "rule_text required" }, 400);
  }
  const md = await readPendingRules(name);
  const list = parsePending(md);
  const target = list.find((r) => r.id === ruleId);
  if (!target) return c.json({ error: "rule not found" }, 404);
  if (target.status !== "pending") return c.json({ error: `already ${target.status}` }, 409);
  target.rule_text = body.rule_text;
  await serializePending(name, list);
  return c.json({ ok: true, rule: target });
});

// Re-export the parser for tests.
export const __forTests = { parsePending };
