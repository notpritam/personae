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
  /** Joined preview of all messages. For single-message replies this is
   *  the full content; for multi-message replies it's "\n\n"-joined. */
  text: string;
  /** When the AI chose to burst into multiple short messages instead of
   *  one long one, this is the parsed list (length 1..MAX_BURST). When
   *  unset or length===1, behave as a single-message reply. */
  messages?: string[];
  /** The exact prompt that produced this candidate, for audit + ruleproposer. */
  prompt: string;
  /** Surfaces non-fatal errors per-lens so a single claude blip doesn't
   * nuke the whole batch. When error is set, text is the empty string. */
  error?: string;
}

const BURST_SEPARATOR = "<<BREAK>>";
const MAX_BURST = 3;

// Splits a claude response on <<BREAK>> markers and returns 1..MAX_BURST
// trimmed messages. Empty fragments are dropped. Caller treats length===1
// as the legacy single-message case.
export function parseBurstMessages(raw: string): string[] {
  const parts = raw
    .split(BURST_SEPARATOR)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (parts.length === 0) return [raw.trim()];
  return parts.slice(0, MAX_BURST);
}

export const LENS_NAMES = ["direct", "curious", "warm", "playful", "extra_concise"] as const;
export type LensName = (typeof LENS_NAMES)[number];

// Common appendix every lens gets. Tells claude it MAY split into up to 3
// short bursts to feel more human — most fans send DMs as fragments, not
// paragraphs. Only used when the reply is naturally bursty (acknowledgment
// + follow-up, or two distinct thoughts). Otherwise stick to one message.
const BURST_INSTRUCTION = [
  "",
  "BURSTING:",
  `You MAY split your reply into up to ${MAX_BURST} short messages by emitting "${BURST_SEPARATOR}" on its own line between them. Real DMs are often sent as fragments instead of one paragraph.`,
  "Use bursting ONLY when it feels natural — usually for one of:",
  "  • acknowledgment then a follow-up question",
  "  • short reaction then a thought",
  "  • two distinct things (don't cram both into one sentence)",
  "Default to a single message. Never burst just to look human.",
  `Each fragment must independently obey the length and voice rules — splitting one long reply into ${MAX_BURST} ≠ longer total.`,
].join("\n");

const LENS_INSTRUCTIONS: Record<LensName, string> = {
  direct:
    [
      "Answer their last message head-on. No deflection, no follow-up question.",
      "Statement-only. If they asked something, just answer it.",
      "Length: 3–10 words.",
    ].join("\n") + BURST_INSTRUCTION,
  curious:
    [
      "Acknowledge briefly then ask one short follow-up question that keeps the conversation alive.",
      "The question should be specific to something they just said, not generic.",
      "Length: 6–20 words, end with a question mark (don't double up — only the question is allowed to violate the no-trailing-period rule).",
    ].join("\n") + BURST_INSTRUCTION,
  warm:
    [
      "Mirror their emotional tone. If they're sharing something positive, gently celebrate. If something hard, validate first then offer presence (not a solution).",
      "No empty 'aww' or 'omg that's amazing' — be specific to what they said.",
      "Length: 5–15 words. Optional one approved emoji at the end.",
    ].join("\n") + BURST_INSTRUCTION,
  playful:
    [
      "Light, slightly teasing, slightly self-deprecating. Use a fragment, an asymmetric reply, or a dry one-word reaction.",
      "Don't try too hard — playfulness lives in restraint. No exclamation marks.",
      "Length: 2–12 words.",
    ].join("\n") + BURST_INSTRUCTION,
  extra_concise: [
    "Extreme adherence to voice.md style rules. Lowercase, fragments, dropped pronouns where natural, no trailing period.",
    "Treat any voice-rule violation as a fatal error — better to send one word than to break a rule.",
    "Length: 1–8 words. One message only — never burst on this lens.",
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
  /** When generating a reply to a comment, the prompt-builder gets a
   *  dedicated section with the post's caption + operator context.md so
   *  claude grounds the reply on what the post is actually about. */
  postContext?: {
    caption: string;
    context_md: string;
    media_type: string;
    likes_count: number;
    posted_at_text: string;
  };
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

// Single-candidate path for comment replies. Comments don't need the
// 5-lens spread — they're short, public, and reply volume is high. We
// run one claude call with no lens steering; the prompt's voice rules +
// human-voice research + post context do the work.
export async function generateOneCandidate(opts: GenerateCandidatesOpts): Promise<ReplyCandidate> {
  const exec = opts.exec ?? defaultExec;
  const prompt = await buildReplyPrompt({
    avatarName: opts.avatarName,
    ...(opts.personId !== undefined ? { personId: opts.personId } : {}),
    ...(opts.session !== undefined ? { session: opts.session } : {}),
    ...(opts.postContext !== undefined ? { postContext: opts.postContext } : {}),
  });
  const { text: rawText, error } = await runOne(prompt, exec);
  if (error !== undefined || rawText.length === 0) {
    const candidate: ReplyCandidate = { lens: "direct", text: rawText, prompt };
    if (error !== undefined) candidate.error = error;
    return candidate;
  }
  const messages = parseBurstMessages(rawText);
  const text = messages.join("\n\n");
  // Use "direct" as the lens label since there's no real lens — it's just
  // claude's first-instinct reply respecting all grounding.
  const candidate: ReplyCandidate = { lens: "direct", text, prompt };
  if (messages.length > 1) candidate.messages = messages;
  return candidate;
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
        ...(opts.postContext !== undefined ? { postContext: opts.postContext } : {}),
        lens: { name: LENS_LABELS[lens], instructions: LENS_INSTRUCTIONS[lens] },
      }).then((prompt) => ({ lens, prompt })),
    ),
  );

  // Fire all 5 in parallel — this is the whole point of the lenses approach.
  const results = await Promise.all(
    prompts.map(async ({ lens, prompt }) => {
      const { text: rawText, error } = await runOne(prompt, exec);
      if (error !== undefined || rawText.length === 0) {
        const candidate: ReplyCandidate = { lens, text: rawText, prompt };
        if (error !== undefined) candidate.error = error;
        return candidate;
      }
      // Parse bursts from the raw response. Single-message replies (most
      // common) come back as a 1-element array — we strip the messages field
      // in that case so downstream code keeps the cheap single-string path.
      const messages = parseBurstMessages(rawText);
      const text = messages.join("\n\n");
      const candidate: ReplyCandidate = { lens, text, prompt };
      if (messages.length > 1) candidate.messages = messages;
      return candidate;
    }),
  );

  return results;
}
