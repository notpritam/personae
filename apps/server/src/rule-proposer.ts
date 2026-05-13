// apps/server/src/rule-proposer.ts
// After an operator picks one of N candidate replies (with an optional
// remark), this module spawns claude to analyse "picked vs not-picked +
// remark + fan context" and propose 0-3 short rules that, if approved by
// the operator, would shift future replies toward the picked style.
//
// Rules are written to avatars/<n>/pending_rules.md as a block per rule.
// The /rules dashboard surfaces them for Approve / Reject / Edit, which
// merges into voice.md AUTO, persona.md AUTO, or people/<id>/learned.md
// based on the rule's declared scope.
//
// The spawn is non-blocking — the playground/approvals route fires it as
// `void proposeRulesFromPick(...)`. Errors are warn-logged, never raised
// into the user-facing response.

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import {
  avatarPendingRulesPath,
  personaPath,
  readAvatarLearnedRules,
  readFanLearned,
  voicePath,
  type LearningEvent,
} from "@personae/persona";
import { atomicWrite } from "@personae/persona";
import { defaultExec, type ExecFn } from "./exec.js";
import { warn } from "./log.js";

async function loadIfExists(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return "";
  }
}

export type RuleScope = "avatar_voice" | "avatar_persona" | "fan_learned";

export interface ProposedRule {
  id: string;
  scope: RuleScope;
  /** Required for scope=fan_learned, optional otherwise. */
  person_id: string | null;
  reasoning: string;
  rule_text: string;
  confidence: "high" | "medium" | "low";
  created_at: string;
  source_pick_ts: string;
  status: "pending";
}

const PROPOSER_INSTRUCTIONS = `
You analyse a single operator pick event and propose 0-3 SHORT rules that, if
applied, would make future replies of THIS avatar more like the picked
candidate and less like the rejected ones. Then output them in a STRICT
pipe-delimited format below — nothing else, no preamble.

Output ONE rule per line. Empty output is acceptable (means no high-quality
rule can be inferred). Format:

scope|confidence|rule_text|reasoning

Where:
- scope = avatar_voice | avatar_persona | fan_learned
  * avatar_voice = a style/format rule (lowercase, length, punctuation, emoji)
  * avatar_persona = a content/character rule (what the avatar would/wouldn't say)
  * fan_learned = a rule that only applies when replying to THIS specific fan
- confidence = high | medium | low
- rule_text = one imperative sentence (e.g. "Never end short replies with a period.")
- reasoning = one sentence, why this rule from the evidence

Hard rules:
- DO NOT restate rules that are already present in the existing rule files.
- DO NOT propose rules with confidence=low UNLESS the operator's remark
  explicitly mentioned that point.
- DO NOT propose more than 3 rules.
- DO NOT pad with explanations or markdown — just lines of
  scope|confidence|rule_text|reasoning.
- If no rule is warranted, output literally nothing.
`.trim();

interface RawRule {
  scope: RuleScope;
  confidence: ProposedRule["confidence"];
  rule_text: string;
  reasoning: string;
}

function parseLine(line: string): RawRule | null {
  const parts = line.split("|").map((p) => p.trim());
  if (parts.length !== 4) return null;
  const [scope, confidence, rule_text, reasoning] = parts;
  if (scope !== "avatar_voice" && scope !== "avatar_persona" && scope !== "fan_learned") return null;
  if (confidence !== "high" && confidence !== "medium" && confidence !== "low") return null;
  if (!rule_text || !reasoning) return null;
  return { scope, confidence, rule_text, reasoning };
}

function renderRuleBlock(rule: ProposedRule): string {
  const personLine = rule.person_id !== null ? `- person_id: ${rule.person_id}\n` : "";
  return (
    [
      `## RULE-${rule.id}`,
      `- scope: ${rule.scope}`,
      `- confidence: ${rule.confidence}`,
      `- created_at: ${rule.created_at}`,
      `- source_pick_ts: ${rule.source_pick_ts}`,
      personLine ? personLine.trimEnd() : "",
      `- status: ${rule.status}`,
      "",
      `**Reasoning:** ${rule.reasoning}`,
      "",
      `**Rule:** ${rule.rule_text}`,
      "",
      "---",
      "",
    ]
      .filter((s) => s !== "")
      .join("\n") + "\n"
  );
}

function newRuleId(): string {
  return Math.random().toString(36).slice(2, 12);
}

interface ProposeOpts {
  exec?: ExecFn;
  cliCmd?: string;
}

export async function proposeRulesFromPick(
  event: LearningEvent,
  opts: ProposeOpts = {},
): Promise<ProposedRule[]> {
  const exec = opts.exec ?? defaultExec;
  const cliCmd = opts.cliCmd ?? "claude";

  const picked = event.candidates[event.picked_index];
  if (!picked) return [];
  const notPicked = event.candidates.filter((_, i) => i !== event.picked_index);

  const [voice, persona, avatarLearned, fanLearned] = await Promise.all([
    loadIfExists(voicePath(event.avatar)),
    loadIfExists(personaPath(event.avatar)),
    readAvatarLearnedRules(event.avatar),
    event.person_id !== null ? readFanLearned(event.avatar, event.person_id) : Promise.resolve(""),
  ]);

  const prompt = [
    PROPOSER_INSTRUCTIONS,
    "",
    "# Current avatar voice rules",
    voice.trim() || "(none)",
    "",
    "# Current avatar persona",
    persona.trim() || "(none)",
    "",
    "# Avatar-level learned rules",
    avatarLearned.trim() || "(none)",
    "",
    event.person_id !== null
      ? `# Fan-specific learned rules (person ${event.person_id})\n${fanLearned.trim() || "(none)"}\n`
      : "",
    event.fan_message ? `# Last incoming message from them\n${event.fan_message}\n` : "",
    `# Picked candidate (lens: ${picked.lens})`,
    picked.text,
    "",
    "# Not-picked candidates",
    notPicked.map((c) => `[${c.lens}] ${c.text}`).join("\n"),
    "",
    `# Operator's remark on why they picked this one`,
    event.remark.trim() || "(no remark)",
    "",
    "Now output 0-3 lines of scope|confidence|rule_text|reasoning. Nothing else.",
  ]
    .filter((s) => s.length > 0)
    .join("\n");

  let stdout: string;
  try {
    const result = await exec(cliCmd, ["-p", "-"], prompt);
    if (result.code !== 0) {
      warn("rule_proposer.exit", { code: result.code, stderr: result.stderr.slice(0, 200) });
      return [];
    }
    stdout = result.stdout;
  } catch (e) {
    warn("rule_proposer.threw", { err: String(e instanceof Error ? e.message : e) });
    return [];
  }

  const lines = stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l.includes("|"));

  const rules: ProposedRule[] = [];
  const seenIds = new Set<string>();
  for (const line of lines) {
    if (rules.length >= 3) break;
    const raw = parseLine(line);
    if (!raw) continue;
    // Drop low-confidence rules unless the remark referenced them — proxy:
    // remark is non-empty.
    if (raw.confidence === "low" && event.remark.trim().length === 0) continue;
    // Drop rules that are already present in any of the rule files (cheap
    // substring match — claude tends to almost-quote existing rules back).
    const haystack = (voice + persona + avatarLearned + fanLearned).toLowerCase();
    if (haystack.includes(raw.rule_text.toLowerCase().slice(0, 40))) continue;

    let id = newRuleId();
    while (seenIds.has(id)) id = newRuleId();
    seenIds.add(id);

    rules.push({
      id,
      scope: raw.scope,
      person_id: raw.scope === "fan_learned" ? event.person_id : null,
      reasoning: raw.reasoning,
      rule_text: raw.rule_text,
      confidence: raw.confidence,
      created_at: new Date().toISOString(),
      source_pick_ts: event.ts,
      status: "pending",
    });
  }

  if (rules.length === 0) return [];

  // Append to pending_rules.md atomically — read, concat, write.
  const path = avatarPendingRulesPath(event.avatar);
  const existing = existsSync(path) ? await readFile(path, "utf8") : "";
  const appended = existing + rules.map(renderRuleBlock).join("");
  await atomicWrite(path, appended);
  return rules;
}
