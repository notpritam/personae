// apps/server/src/candidate-replier.ts
// Generates 5 candidate replies in parallel, each steered by a different
// style lens. The operator picks one in the playground or approvals queue;
// the pick + (optional) remark feeds the rule-proposer.
//
// All 5 calls share the same base grounding (persona+voice+fan+research+
// tail+session) — only the appended `# Style lens` section differs. So the
// candidates are stylistically distinct, factually consistent.

import { defaultExec, type ExecFn } from "./exec.js";
import { buildReplyPrompt, type SessionTurn } from "./reply-prompt.js";

export interface ReplyCandidate {
  lens: LensName;
  text: string;
  /** The exact prompt that produced this candidate, for audit + ruleproposer. */
  prompt: string;
  /** Surfaces non-fatal errors per-lens so a single claude blip doesn't
   * nuke the whole batch. When error is set, text is the empty string. */
  error?: string;
}

export const LENS_NAMES = ["direct", "curious", "warm", "playful", "extra_concise"] as const;
export type LensName = (typeof LENS_NAMES)[number];

const LENS_INSTRUCTIONS: Record<LensName, string> = {
  direct: [
    "Answer their last message head-on. No deflection, no follow-up question.",
    "Statement-only. If they asked something, just answer it.",
    "Length: 3–10 words.",
  ].join("\n"),
  curious: [
    "Acknowledge briefly then ask one short follow-up question that keeps the conversation alive.",
    "The question should be specific to something they just said, not generic.",
    "Length: 6–20 words, end with a question mark (don't double up — only the question is allowed to violate the no-trailing-period rule).",
  ].join("\n"),
  warm: [
    "Mirror their emotional tone. If they're sharing something positive, gently celebrate. If something hard, validate first then offer presence (not a solution).",
    "No empty 'aww' or 'omg that's amazing' — be specific to what they said.",
    "Length: 5–15 words. Optional one approved emoji at the end.",
  ].join("\n"),
  playful: [
    "Light, slightly teasing, slightly self-deprecating. Use a fragment, an asymmetric reply, or a dry one-word reaction.",
    "Don't try too hard — playfulness lives in restraint. No exclamation marks.",
    "Length: 2–12 words.",
  ].join("\n"),
  extra_concise: [
    "Extreme adherence to voice.md style rules. Lowercase, fragments, dropped pronouns where natural, no trailing period.",
    "Treat any voice-rule violation as a fatal error — better to send one word than to break a rule.",
    "Length: 1–8 words. One message only.",
  ].join("\n"),
};

const LENS_LABELS: Record<LensName, string> = {
  direct: "Direct",
  curious: "Curious",
  warm: "Warm",
  playful: "Playful",
  extra_concise: "Extra concise",
};

export function lensLabel(name: LensName): string {
  return LENS_LABELS[name];
}

export interface GenerateCandidatesOpts {
  avatarName: string;
  personId?: string;
  session?: SessionTurn[];
  /** Override the exec function (for tests). */
  exec?: ExecFn;
}

async function runOne(prompt: string, exec: ExecFn): Promise<{ text: string; error?: string }> {
  try {
    const { code, stdout, stderr } = await exec("claude", ["-p", "-"], prompt);
    if (code !== 0) return { text: "", error: `claude exit ${code}: ${stderr.trim()}` };
    const trimmed = stdout.trim();
    if (trimmed.length === 0) return { text: "", error: "claude returned empty reply" };
    return { text: trimmed };
  } catch (e) {
    return { text: "", error: String(e instanceof Error ? e.message : e) };
  }
}

export async function generateCandidates(opts: GenerateCandidatesOpts): Promise<ReplyCandidate[]> {
  const exec = opts.exec ?? defaultExec;
  // Build all 5 prompts first (each needs its own lens block) — buildReplyPrompt
  // loads the same heavy grounding for each, but cheap reads via fs cache. We
  // could memoise the non-lens portion, but that adds complexity for a sub-100ms
  // saving. Defer until profiling shows it matters.
  const prompts = await Promise.all(
    LENS_NAMES.map((lens) =>
      buildReplyPrompt({
        avatarName: opts.avatarName,
        ...(opts.personId !== undefined ? { personId: opts.personId } : {}),
        ...(opts.session !== undefined ? { session: opts.session } : {}),
        lens: { name: LENS_LABELS[lens], instructions: LENS_INSTRUCTIONS[lens] },
      }).then((prompt) => ({ lens, prompt })),
    ),
  );

  // Fire all 5 in parallel — this is the whole point of the lenses approach.
  const results = await Promise.all(
    prompts.map(async ({ lens, prompt }) => {
      const { text, error } = await runOne(prompt, exec);
      const candidate: ReplyCandidate = { lens, text, prompt };
      if (error !== undefined) candidate.error = error;
      return candidate;
    }),
  );

  return results;
}
