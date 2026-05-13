// apps/server/src/playground-replier.ts
// Builds a grounded Claude prompt for the playground: avatar persona+voice +
// the specific fan's profile/context/notes + an optional real-history tail +
// the operator's simulated conversation, then spawns the local `claude` CLI.
// Stateless — does NOT write to chat.jsonl, facts.md, or anything else.

import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import {
  identitiesOf,
  personaPath,
  personFactsPath,
  readChatTail,
  readNotes,
  readProfile,
  voicePath,
} from "@personae/persona";
import { asPersonId, type Platform } from "@personae/types";
import { readContext } from "./fan-summarizer.js";
import type { ExecFn } from "./claude-replier.js";
import { spawn } from "node:child_process";

const defaultExec: ExecFn = (cmd, args, stdin) =>
  new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    p.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    p.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    p.stdin.write(stdin);
    p.stdin.end();
  });

async function loadIfExists(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return "";
  }
}

async function readIfExists(path: string): Promise<string> {
  if (!existsSync(path)) return "";
  return readFile(path, "utf8");
}

export interface PlaygroundTurn {
  role: "user" | "assistant";
  text: string;
}

export interface PlaygroundReplyResult {
  reply: string;
  prompt: string;
}

export async function buildPlaygroundPrompt(
  avatarName: string,
  personIdRaw: string,
  session: PlaygroundTurn[],
): Promise<string> {
  const personId = asPersonId(personIdRaw);
  const [persona, voice, profile, context, notes, facts, identities] = await Promise.all([
    loadIfExists(personaPath(avatarName)),
    loadIfExists(voicePath(avatarName)),
    readProfile(avatarName, personId),
    readContext(avatarName, personId),
    readNotes(avatarName, personId),
    readIfExists(personFactsPath(avatarName, personIdRaw)),
    identitiesOf(avatarName, personId),
  ]);

  const displayName = profile?.display_name ?? "(unknown fan)";

  // Pull the most-recent real conversation tail from the fan's primary
  // identity (first linked). Lets the AI condition on actual prior dialogue
  // instead of starting cold. If the fan has no identities or no chat history
  // yet, this just gracefully degrades to an empty section.
  let realTail = "";
  const primary = identities[0];
  if (primary) {
    const tail = await readChatTail(avatarName, primary.platform as Platform, primary.handle, 12);
    if (tail.length > 0) {
      realTail = tail.map((m) => `${m.dir === "in" ? "them" : "you"}: ${m.text}`).join("\n");
    }
  }

  const sessionTranscript = session.map((m) => `${m.role === "user" ? "them" : "you"}: ${m.text}`).join("\n");

  return [
    `You are roleplaying as the character described below. Reply to the last message from ${displayName}.`,
    "",
    "# Your persona",
    persona.trim() || "(none)",
    "",
    "# Your voice rules",
    voice.trim() || "(none)",
    "",
    `# About ${displayName}`,
    context.trim() || "(no context summary yet)",
    "",
    "# Known facts about them",
    facts.trim() || "(none extracted yet)",
    "",
    "# Operator notes about them",
    notes.trim() || "(none)",
    "",
    "# Recent real conversation history",
    realTail || "(no prior real messages)",
    "",
    "# Current simulated conversation",
    sessionTranscript || "(empty — this is the first turn)",
    "",
    "Output ONLY the reply text, nothing else. One or two short sentences max. No quotes, no preamble.",
  ].join("\n");
}

export async function generatePlaygroundReply(
  avatarName: string,
  personIdRaw: string,
  session: PlaygroundTurn[],
  opts: { exec?: ExecFn } = {},
): Promise<PlaygroundReplyResult> {
  const exec = opts.exec ?? defaultExec;
  const prompt = await buildPlaygroundPrompt(avatarName, personIdRaw, session);
  const { code, stdout, stderr } = await exec("claude", ["-p", "-"], prompt);
  if (code !== 0) throw new Error(`claude exit ${code}: ${stderr.trim()}`);
  const reply = stdout.trim();
  if (!reply) throw new Error("claude returned empty reply");
  return { reply, prompt };
}
