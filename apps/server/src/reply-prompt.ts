// apps/server/src/reply-prompt.ts
// Single source-of-truth prompt builder for every claude reply path
// (real auto-reply, playground single, 5-candidate lenses). Loads avatar
// persona+voice+learned, the global human-voice research file, the fan's
// facts/context/notes/learned/controls, the recent real chat tail, and the
// ephemeral session messages. Returns a fully-rendered prompt string.
//
// Centralising this means the real bot and the playground can never drift:
// what you see in the playground is exactly what the bot would have sent.

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  getIdentityDb,
  identitiesOf,
  personaPath,
  personFactsPath,
  readChatTail,
  readFanControls,
  readFanLearned,
  readAvatarLearnedRules,
  readNotes,
  readProfile,
  renderFanControlsForPrompt,
  voicePath,
} from "@personae/persona";
import { asPersonId, type Platform } from "@personae/types";
import { readContext } from "./fan-summarizer.js";

async function loadIfExists(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return "";
  }
}

async function readMdIfExists(path: string): Promise<string> {
  if (!existsSync(path)) return "";
  return readFile(path, "utf8");
}

// Locate docs/voice-human-research.md relative to the repo root. We walk up
// from this source file until we find the docs/ folder. Cached after first
// resolve. Empty string if not found (graceful degrade — prompt still works).
let cachedResearch: string | null = null;
async function loadHumanVoiceResearch(): Promise<string> {
  if (cachedResearch !== null) return cachedResearch;
  const here = dirname(fileURLToPath(import.meta.url));
  let dir = here;
  for (let i = 0; i < 10; i++) {
    const candidate = resolve(dir, "docs", "voice-human-research.md");
    if (existsSync(candidate)) {
      cachedResearch = await readFile(candidate, "utf8");
      return cachedResearch;
    }
    const parent = resolve(dir, "..");
    if (parent === dir) break;
    dir = parent;
  }
  cachedResearch = "";
  return cachedResearch;
}

export interface SessionTurn {
  role: "user" | "assistant";
  text: string;
}

export interface BuildReplyPromptOpts {
  avatarName: string;
  /** When provided, the fan's per-person grounding (facts/context/notes/
   * learned/controls) is loaded and used. When omitted, only avatar-level
   * grounding is loaded. */
  personId?: string;
  /** Real conversation tail to ground on. When personId resolves to at least
   * one identity, we fall back to the first identity's chat history if the
   * caller doesn't pass platform+handle. */
  platform?: Platform;
  handle?: string;
  /** How many tail messages to include. Default 16. */
  tailLimit?: number;
  /** Ephemeral session (playground messages). The most recent user message
   * is what the AI is replying to. */
  session?: SessionTurn[];
  /** Optional lens instruction injected into a dedicated section so the
   * 5-candidate generator can steer claude towards distinct styles. */
  lens?: { name: string; instructions: string };
  /** When set, the reply target is a comment on this post. The prompt then
   *  carries the post's caption + operator-context.md so claude grounds
   *  the reply on what the post itself is about. */
  postContext?: {
    caption: string;
    context_md: string;
    media_type: string;
    likes_count: number;
    posted_at_text: string;
  };
}

export async function buildReplyPrompt(opts: BuildReplyPromptOpts): Promise<string> {
  const tailLimit = opts.tailLimit ?? 16;
  const session = opts.session ?? [];

  const [persona, voice, humanResearch, avatarLearned] = await Promise.all([
    loadIfExists(personaPath(opts.avatarName)),
    loadIfExists(voicePath(opts.avatarName)),
    loadHumanVoiceResearch(),
    readAvatarLearnedRules(opts.avatarName),
  ]);

  let fanBlock = "";
  let displayName = "the recipient";
  let chatTail: string = "";

  if (opts.personId !== undefined && opts.personId.length > 0) {
    const personId = asPersonId(opts.personId);
    const [profile, context, notes, facts, learned, controls, identities] = await Promise.all([
      readProfile(opts.avatarName, personId),
      readContext(opts.avatarName, personId),
      readNotes(opts.avatarName, personId),
      readMdIfExists(personFactsPath(opts.avatarName, opts.personId)),
      readFanLearned(opts.avatarName, opts.personId),
      readFanControls(opts.avatarName, opts.personId),
      identitiesOf(opts.avatarName, personId),
    ]);
    displayName = profile?.display_name ?? "the recipient";

    const controlsBlock = renderFanControlsForPrompt(controls);
    // Recent public comments this person has left on our posts — gives the
    // AI context on what they've ALREADY said in the open, so replies can
    // call back to it without being repetitive. Capped at last 10.
    let publicCommentsBlock = "";
    const db = getIdentityDb();
    if (db) {
      try {
        const rows = db
          .prepare(
            `SELECT c.text_preview, c.utime, p.caption
             FROM comment_index c
             LEFT JOIN post_index p ON p.post_id = c.post_id
             WHERE c.person_id = ?
             ORDER BY c.utime DESC
             LIMIT 10`,
          )
          .all(opts.personId) as Array<{
          text_preview: string | null;
          utime: number;
          caption: string | null;
        }>;
        if (rows.length > 0) {
          publicCommentsBlock = rows
            .reverse()
            .map((r) => {
              const when = new Date(r.utime * 1000).toISOString().slice(0, 10);
              const capHint = r.caption ? ` (on: ${r.caption.slice(0, 40)})` : "";
              return `${when}${capHint}: "${(r.text_preview ?? "").trim()}"`;
            })
            .join("\n");
        }
      } catch {
        // non-fatal — skip the section if the DB call fails.
      }
    }

    fanBlock = [
      `# About ${displayName}`,
      context.trim() || "(no AI context summary yet)",
      "",
      "# Known facts about them",
      facts.trim() || "(none extracted yet)",
      "",
      "# Operator notes about them",
      notes.trim() || "(none)",
      "",
      `# Public comments ${displayName} has left on your posts`,
      publicCommentsBlock || "(none scraped)",
      "",
      `# Learned rules specific to ${displayName}`,
      learned.trim() || "(none — first time replying or no operator picks logged yet)",
      "",
      `# Operator's manual controls for ${displayName}`,
      controlsBlock || "(all defaults)",
      "",
    ].join("\n");

    // Tail comes from caller's platform+handle when provided, else fall back
    // to the fan's primary identity.
    const tailPlatform = opts.platform ?? (identities[0]?.platform as Platform | undefined);
    const tailHandle = opts.handle ?? identities[0]?.handle;
    if (tailPlatform !== undefined && tailHandle !== undefined) {
      const tail = await readChatTail(opts.avatarName, tailPlatform, tailHandle, tailLimit);
      if (tail.length > 0) {
        chatTail = tail.map((m) => `${m.dir === "in" ? "them" : "you"}: ${m.text}`).join("\n");
      }
    }
  } else if (opts.platform !== undefined && opts.handle !== undefined) {
    const tail = await readChatTail(opts.avatarName, opts.platform, opts.handle, tailLimit);
    if (tail.length > 0) {
      chatTail = tail.map((m) => `${m.dir === "in" ? "them" : "you"}: ${m.text}`).join("\n");
    }
  }

  const sessionTranscript =
    session.length > 0
      ? session.map((m) => `${m.role === "user" ? "them" : "you"}: ${m.text}`).join("\n")
      : "";

  const lensBlock =
    opts.lens !== undefined
      ? [`# Style lens for this candidate: ${opts.lens.name}`, opts.lens.instructions, ""].join("\n")
      : "";

  const postBlock =
    opts.postContext !== undefined
      ? [
          "# The post being commented on",
          `Caption: ${opts.postContext.caption || "(no caption)"}`,
          `Media: ${opts.postContext.media_type} · ${opts.postContext.likes_count} likes · posted ${opts.postContext.posted_at_text || "—"}`,
          "",
          "# Operator's context for THIS post",
          opts.postContext.context_md.trim() ||
            "(no operator context written yet — fall back to general voice rules)",
          "",
          "# Reply target",
          "The 'current conversation' below is the COMMENT you are replying to. Comments are short, public, often emoji-heavy. Keep replies short and human. NEVER restate the comment back at them. Match the energy.",
          "",
        ].join("\n")
      : "";

  return [
    `You are roleplaying as the character described below. Reply to the last message from ${displayName}.`,
    "",
    "# Your persona",
    persona.trim() || "(none)",
    "",
    "# Your voice rules",
    voice.trim() || "(none)",
    "",
    "# Avatar-level learned rules (operator-approved)",
    avatarLearned.trim() || "(none yet)",
    "",
    fanBlock,
    postBlock,
    "# How to sound human, not like an AI (load-bearing — every reply must obey these)",
    humanResearch.trim() || "(research file not found)",
    "",
    "# Recent real conversation history",
    chatTail || "(no prior messages on record)",
    "",
    "# Current conversation (most recent message is what you reply to)",
    sessionTranscript || "(empty — this is the first turn)",
    "",
    lensBlock,
    "Output ONLY the reply text, nothing else. No quotes around it, no preamble. Obey every voice rule and human-sounding guideline above. If the lens contradicts a hard voice rule, the voice rule wins.",
  ]
    .filter((s) => s.length > 0)
    .join("\n");
}
