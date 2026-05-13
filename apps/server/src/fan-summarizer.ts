// apps/server/src/fan-summarizer.ts
// Spawns the local `claude` CLI to extract structured facts and a long-form
// context summary for a fan, from their persisted chat tails + identities +
// existing facts/notes. Mirrors claude-replier.ts's exec abstraction so tests
// can inject a fake.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { mkdir } from "node:fs/promises";
import type { Fact, FactCategory, FactConfidence, PersonId, Platform } from "@personae/types";
import {
  atomicWrite,
  FACT_BANLIST,
  identitiesOf,
  parseFacts,
  personDir,
  personFactsPath,
  readChatTail,
  readNotes,
  readProfile,
  renderFacts,
} from "@personae/persona";

export type ExecFn = (
  cmd: string,
  args: string[],
  stdin: string,
) => Promise<{ code: number; stdout: string; stderr: string }>;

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

export interface SummarizerOpts {
  exec?: ExecFn;
  cliCmd?: string;
  cliArgs?: string[];
  chatTailLen?: number;
}

const FACT_CATEGORIES: ReadonlyArray<FactCategory> = [
  "location",
  "job",
  "family",
  "pets",
  "hobbies",
  "preferences",
];

const FACT_CONFIDENCES: ReadonlyArray<FactConfidence> = ["stated", "inferred", "low"];

interface TailLine {
  dir: "in" | "out";
  text: string;
  ts: string;
}

async function gatherChatTail(avatarName: string, personId: PersonId, totalCap: number): Promise<TailLine[]> {
  const ids = await identitiesOf(avatarName, personId);
  const perIdentity = Math.max(1, Math.ceil(totalCap / Math.max(1, ids.length)));
  const all: TailLine[] = [];
  for (const id of ids) {
    const tail = await readChatTail(avatarName, id.platform as Platform, id.handle, perIdentity);
    for (const m of tail) {
      all.push({ dir: m.dir, text: m.text, ts: m.ts });
    }
  }
  all.sort((a, b) => a.ts.localeCompare(b.ts));
  if (all.length > totalCap) {
    return all.slice(all.length - totalCap);
  }
  return all;
}

function buildFactsPrompt(displayName: string, tail: TailLine[], existingFactsText: string): string {
  const transcript = tail.map((m) => `${m.dir === "in" ? "them" : "you"}: ${m.text}`).join("\n");
  const cats = FACT_CATEGORIES.join(", ");
  const banlist = FACT_BANLIST.join(", ");
  return [
    `You extract structured facts about a person from their chat with you.`,
    "",
    `PERSON: ${displayName}`,
    "",
    `OUTPUT FORMAT: one fact per line, EXACTLY:`,
    `<category> | <value> | <confidence> | <evidence quote>`,
    "",
    `RULES:`,
    `- <category> must be one of: ${cats}`,
    `- <confidence> must be one of: ${FACT_CONFIDENCES.join(", ")}`,
    `- <value> is 1-200 chars; concise key-fact-like phrase.`,
    `- <evidence quote> is a short verbatim snippet from the transcript.`,
    `- NEVER emit a value containing any of these banlist substrings (case-insensitive): ${banlist}`,
    `- NO preamble, NO trailing commentary. Empty output = no extractable facts.`,
    `- Do NOT duplicate facts that already exist below.`,
    "",
    `EXISTING FACTS (don't duplicate):`,
    existingFactsText || "(none)",
    "",
    `TRANSCRIPT (most recent ${tail.length} messages):`,
    transcript || "(empty)",
    "",
    `YOUR OUTPUT:`,
  ].join("\n");
}

function isFactCategory(s: string): s is FactCategory {
  return (FACT_CATEGORIES as readonly string[]).includes(s);
}

function isFactConfidence(s: string): s is FactConfidence {
  return (FACT_CONFIDENCES as readonly string[]).includes(s);
}

interface ParsedExtractedFact {
  k: FactCategory;
  v: string;
  confidence: FactConfidence;
  evidence: string;
}

function parseExtractorOutput(stdout: string): ParsedExtractedFact[] {
  const out: ParsedExtractedFact[] = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    const parts = line.split("|").map((s) => s.trim());
    if (parts.length < 4) continue;
    const [k, v, confidence, ...evidenceParts] = parts;
    const evidence = evidenceParts.join("|").trim();
    if (k === undefined || v === undefined || confidence === undefined) continue;
    if (!isFactCategory(k)) continue;
    if (!isFactConfidence(confidence)) continue;
    if (v.length === 0 || v.length > 200) continue;
    out.push({ k, v, confidence, evidence });
  }
  return out;
}

function violatesBanlist(v: string): boolean {
  const lower = v.toLowerCase();
  for (const term of FACT_BANLIST) {
    if (lower.includes(term)) return true;
  }
  return false;
}

function factSignature(k: FactCategory, v: string): string {
  return `${k}:${v.trim().toLowerCase()}`;
}

export async function extractFacts(
  avatarName: string,
  personId: PersonId,
  opts: SummarizerOpts = {},
): Promise<{ appended: number }> {
  const exec = opts.exec ?? defaultExec;
  const cmd = opts.cliCmd ?? "claude";
  const args = opts.cliArgs ?? ["-p", "-"];
  const tailLen = opts.chatTailLen ?? 50;

  const profile = await readProfile(avatarName, personId);
  const displayName = profile?.display_name ?? "fan";
  const tail = await gatherChatTail(avatarName, personId, tailLen);
  const factsPath = personFactsPath(avatarName, personId);
  const existingFactsText = existsSync(factsPath) ? await readFile(factsPath, "utf8") : "";
  const existing = existingFactsText ? safeParseFacts(existingFactsText) : [];

  const prompt = buildFactsPrompt(displayName, tail, existingFactsText);
  const { code, stdout, stderr } = await exec(cmd, args, prompt);
  if (code !== 0) {
    throw new Error(`claude exit ${code}: ${stderr.trim()}`);
  }

  const parsed = parseExtractorOutput(stdout);
  if (parsed.length === 0) return { appended: 0 };

  const existingSigs = new Set(existing.map((f) => factSignature(f.k, f.v)));
  const now = new Date().toISOString();
  const additions: Fact[] = [];
  for (const p of parsed) {
    if (violatesBanlist(p.v)) continue;
    const sig = factSignature(p.k, p.v);
    if (existingSigs.has(sig)) continue;
    existingSigs.add(sig);
    additions.push({
      k: p.k,
      v: p.v,
      confidence: p.confidence,
      evidence: p.evidence,
      source_msg_id: `auto:${now}`,
      added_at: now,
      status: "active",
      confirmations: [],
      mode: "inferred",
    });
  }

  if (additions.length === 0) return { appended: 0 };

  const next = [...existing, ...additions];
  const handle = displayName;
  await mkdir(personDir(avatarName, personId), { recursive: true });
  await atomicWrite(factsPath, renderFacts(handle, next));
  return { appended: additions.length };
}

function safeParseFacts(md: string): Fact[] {
  try {
    return parseFacts(md);
  } catch {
    return [];
  }
}

function buildContextPrompt(
  displayName: string,
  tail: TailLine[],
  factsText: string,
  notesText: string,
): string {
  const transcript = tail.map((m) => `${m.dir === "in" ? "them" : "you"}: ${m.text}`).join("\n");
  return [
    `You are summarizing a fan's relationship with the operator's persona, in long-form markdown.`,
    "",
    `PERSON: ${displayName}`,
    "",
    `Produce a single markdown document with this exact structure:`,
    `# Context — ${displayName}`,
    ``,
    `Then 1-4 short paragraphs covering:`,
    `1. who this person seems to be (tone, vibe, what they share)`,
    `2. relationship history (when did they show up, recurring topics)`,
    `3. what to do (engage on, ask about, tease, etc)`,
    `4. what to avoid (banlist, boundaries, sensitive areas)`,
    "",
    `Do NOT include preamble like "Here is the document". Output ONLY the markdown.`,
    `Do NOT use vulnerability/exploitation framing. Treat the person with respect.`,
    "",
    `FACTS:`,
    factsText || "(none)",
    "",
    `OPERATOR NOTES:`,
    notesText || "(none)",
    "",
    `TRANSCRIPT (most recent ${tail.length} messages):`,
    transcript || "(empty)",
    "",
    `YOUR OUTPUT:`,
  ].join("\n");
}

function contextPath(avatarName: string, personId: PersonId): string {
  return join(personDir(avatarName, personId), "context.md");
}

export async function refreshContext(
  avatarName: string,
  personId: PersonId,
  opts: SummarizerOpts = {},
): Promise<{ length: number }> {
  const exec = opts.exec ?? defaultExec;
  const cmd = opts.cliCmd ?? "claude";
  const args = opts.cliArgs ?? ["-p", "-"];
  const tailLen = opts.chatTailLen ?? 50;

  const profile = await readProfile(avatarName, personId);
  const displayName = profile?.display_name ?? "fan";
  const tail = await gatherChatTail(avatarName, personId, tailLen);
  const factsPath = personFactsPath(avatarName, personId);
  const factsText = existsSync(factsPath) ? await readFile(factsPath, "utf8") : "";
  const notesText = await readNotes(avatarName, personId);

  const prompt = buildContextPrompt(displayName, tail, factsText, notesText);
  const { code, stdout, stderr } = await exec(cmd, args, prompt);
  if (code !== 0) {
    throw new Error(`claude exit ${code}: ${stderr.trim()}`);
  }
  const body = stdout.trim();
  if (body.length === 0) {
    throw new Error("claude returned empty context");
  }
  const path = contextPath(avatarName, personId);
  await mkdir(dirname(path), { recursive: true });
  await atomicWrite(path, body + "\n");
  return { length: body.length };
}

export async function readContext(avatarName: string, personId: PersonId): Promise<string> {
  const path = contextPath(avatarName, personId);
  if (!existsSync(path)) return "";
  return readFile(path, "utf8");
}
