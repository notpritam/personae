// packages/persona/src/controls.ts
// Per-fan operator-controlled tone/format/behaviour overrides. Read by the
// reply prompt builder so the AI's mouth obeys the operator's manual settings
// for THIS fan. Distinct from learned rules (proposed by the rule-proposer)
// and from voice.md (avatar-global). These take effect immediately on save.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { personControlsPath } from "./workspace.js";

export const TONE_PRESETS = [
  "default",
  "casual",
  "warm",
  "flirty",
  "playful",
  "professional",
  "cold",
  "sarcastic",
  "custom",
] as const;
export type TonePreset = (typeof TONE_PRESETS)[number];

export const LENGTH_PREFS = ["terse", "normal", "generous"] as const;
export type LengthPref = (typeof LENGTH_PREFS)[number];

export const REPLY_LATENCIES = ["instant", "minutes", "hour", "longer"] as const;
export type ReplyLatency = (typeof REPLY_LATENCIES)[number];

export const ENERGY_MATCH_MODES = ["match", "one_above", "one_below"] as const;
export type EnergyMatch = (typeof ENERGY_MATCH_MODES)[number];

export const CONVERSATION_GOALS = [
  "build_rapport",
  "keep_at_arms_length",
  "funnel_to_offer",
  "keep_conversation_going",
  "wind_down",
] as const;
export type ConversationGoal = (typeof CONVERSATION_GOALS)[number];

export interface FanControls {
  schema_version: 1;
  tone: TonePreset;
  custom_tone: string;
  length_pref: LengthPref;
  emoji_budget: number;
  address_by_name: boolean;
  custom_instructions: string;
  topic_blocklist: string[];
  reply_latency: ReplyLatency;
  send_first_allowed: boolean;
  mirror_language: boolean;
  conversation_goal: ConversationGoal;
  energy_match: EnergyMatch;
  updated_at: string;
}

export function defaultFanControls(): FanControls {
  return {
    schema_version: 1,
    tone: "default",
    custom_tone: "",
    length_pref: "normal",
    emoji_budget: 2,
    address_by_name: false,
    custom_instructions: "",
    topic_blocklist: [],
    reply_latency: "minutes",
    send_first_allowed: false,
    mirror_language: true,
    conversation_goal: "build_rapport",
    energy_match: "match",
    updated_at: new Date(0).toISOString(),
  };
}

export async function readFanControls(avatarName: string, personId: string): Promise<FanControls> {
  const path = personControlsPath(avatarName, personId);
  if (!existsSync(path)) return defaultFanControls();
  try {
    const raw = await readFile(path, "utf8");
    const parsed = JSON.parse(raw) as Partial<FanControls>;
    return { ...defaultFanControls(), ...parsed };
  } catch {
    return defaultFanControls();
  }
}

export async function writeFanControls(
  avatarName: string,
  personId: string,
  patch: Partial<FanControls>,
): Promise<FanControls> {
  const path = personControlsPath(avatarName, personId);
  await mkdir(dirname(path), { recursive: true });
  const current = await readFanControls(avatarName, personId);
  const next: FanControls = {
    ...current,
    ...patch,
    schema_version: 1,
    updated_at: new Date().toISOString(),
  };
  await writeFile(path, JSON.stringify(next, null, 2) + "\n", "utf8");
  return next;
}

// Renders the controls into a prompt section the reply builder injects.
// Returns empty string when every field is at default — no point spending
// tokens on "no opinion".
export function renderFanControlsForPrompt(controls: FanControls): string {
  const lines: string[] = [];
  if (controls.tone !== "default") {
    const tone =
      controls.tone === "custom" && controls.custom_tone.trim().length > 0
        ? controls.custom_tone.trim()
        : controls.tone;
    lines.push(`- Tone: ${tone}`);
  }
  if (controls.length_pref !== "normal") {
    lines.push(`- Length preference: ${controls.length_pref}`);
  }
  if (controls.emoji_budget !== 2) {
    lines.push(`- Emoji budget: ${controls.emoji_budget} per message max`);
  }
  if (controls.address_by_name) {
    lines.push("- OK to address them by name");
  }
  if (controls.topic_blocklist.length > 0) {
    lines.push(`- Forbidden topics with this person: ${controls.topic_blocklist.join(", ")}`);
  }
  if (controls.conversation_goal !== "build_rapport") {
    lines.push(`- Conversation goal: ${controls.conversation_goal.replaceAll("_", " ")}`);
  }
  if (controls.energy_match !== "match") {
    lines.push(`- Energy: ${controls.energy_match.replaceAll("_", " ")} their energy`);
  }
  if (controls.mirror_language) {
    lines.push("- Mirror their language (reply in whatever language they wrote in)");
  }
  if (controls.custom_instructions.trim().length > 0) {
    lines.push(`- Custom instructions from operator: ${controls.custom_instructions.trim()}`);
  }
  return lines.join("\n");
}
