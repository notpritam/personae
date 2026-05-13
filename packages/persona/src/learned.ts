// packages/persona/src/learned.ts
// Auto-learned voice/persona rules — the AI's understanding of how to behave
// based on operator picks in the playground and approvals queue. Two scopes:
//   - per-fan:   people/<id>/learned.md   (rules specific to one fan)
//   - avatar:    avatars/<n>/learned_rules.md (global avatar rules)
// Both are plain markdown so the operator can hand-edit. Pending proposals
// land in avatars/<n>/pending_rules.md and get merged on approval.

import { existsSync } from "node:fs";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  avatarLearnedRulesPath,
  avatarLearningsLogPath,
  avatarPendingRulesPath,
  personLearnedPath,
} from "./workspace.js";

async function readMd(path: string): Promise<string> {
  if (!existsSync(path)) return "";
  return readFile(path, "utf8");
}

async function writeMd(path: string, body: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body, "utf8");
}

export async function readFanLearned(avatarName: string, personId: string): Promise<string> {
  return readMd(personLearnedPath(avatarName, personId));
}

export async function writeFanLearned(avatarName: string, personId: string, body: string): Promise<void> {
  await writeMd(personLearnedPath(avatarName, personId), body);
}

export async function appendFanLearned(avatarName: string, personId: string, rule: string): Promise<void> {
  const existing = await readFanLearned(avatarName, personId);
  const next = existing.length === 0 ? `- ${rule}\n` : `${existing.trimEnd()}\n- ${rule}\n`;
  await writeFanLearned(avatarName, personId, next);
}

export async function readAvatarLearnedRules(avatarName: string): Promise<string> {
  return readMd(avatarLearnedRulesPath(avatarName));
}

export async function writeAvatarLearnedRules(avatarName: string, body: string): Promise<void> {
  await writeMd(avatarLearnedRulesPath(avatarName), body);
}

export async function appendAvatarLearnedRule(avatarName: string, rule: string): Promise<void> {
  const existing = await readAvatarLearnedRules(avatarName);
  const next = existing.length === 0 ? `- ${rule}\n` : `${existing.trimEnd()}\n- ${rule}\n`;
  await writeAvatarLearnedRules(avatarName, next);
}

export async function readPendingRules(avatarName: string): Promise<string> {
  return readMd(avatarPendingRulesPath(avatarName));
}

export async function writePendingRules(avatarName: string, body: string): Promise<void> {
  await writeMd(avatarPendingRulesPath(avatarName), body);
}

// Append-only audit log of every operator pick. Each line is one JSON object.
// The rule-proposer reads recent entries; the dashboard /rules route shows
// a recent-picks panel for context.
export interface LearningEvent {
  ts: string;
  kind: "playground_pick" | "approvals_pick";
  avatar: string;
  person_id: string | null;
  candidates: { lens: string; text: string }[];
  picked_index: number;
  remark: string;
  /** The prompt that produced the picked candidate, for the rule proposer. */
  picked_prompt?: string;
  /** Session-level context the operator was looking at. */
  fan_message?: string;
}

export async function appendLearningEvent(
  avatarName: string,
  event: Omit<LearningEvent, "ts" | "avatar">,
): Promise<LearningEvent> {
  const path = avatarLearningsLogPath(avatarName);
  await mkdir(dirname(path), { recursive: true });
  const enriched: LearningEvent = {
    ts: new Date().toISOString(),
    avatar: avatarName,
    ...event,
  };
  await appendFile(path, JSON.stringify(enriched) + "\n", "utf8");
  return enriched;
}

export async function readLearningEvents(avatarName: string, limit?: number): Promise<LearningEvent[]> {
  const path = avatarLearningsLogPath(avatarName);
  const raw = await readMd(path);
  if (raw.length === 0) return [];
  const lines = raw.split("\n").filter((l) => l.length > 0);
  const slice = limit !== undefined ? lines.slice(-limit) : lines;
  const out: LearningEvent[] = [];
  for (const line of slice) {
    try {
      out.push(JSON.parse(line) as LearningEvent);
    } catch {
      // skip corrupt line
    }
  }
  return out;
}
