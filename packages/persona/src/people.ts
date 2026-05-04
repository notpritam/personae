// packages/persona/src/people.ts
// Per-person record CRUD: facts.md (T6 schema v2) + 4 two-section AUTO/OPERATOR files.
// Owns the per-person directory ~/.personae/avatars/<name>/people/<person_id>/
// (the directory itself is created by T4 createPerson; this layer fills the markdown sidecars).

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import type { Fact, IdentitiesJson, PersonId } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { FACT_BANLIST, parseFacts, renderFacts } from "./facts.js";
import {
  personBoundariesPath,
  personDir,
  personDislikesPath,
  personFactsPath,
  personIdentitiesPath,
  personLikesPath,
  personTimelinePath,
} from "./workspace.js";

export type TwoSectionFile = "likes" | "dislikes" | "boundaries" | "timeline";

export interface PersonRecord {
  identities_json: string;
  facts_md: string;
  facts: Fact[];
  likes_md: string;
  dislikes_md: string;
  boundaries_md: string;
  timeline_md: string;
}

const BEGIN_AUTO = "<!-- BEGIN AUTO -->";
const END_AUTO = "<!-- END AUTO -->";
const BEGIN_OPERATOR = "<!-- BEGIN OPERATOR -->";
const END_OPERATOR = "<!-- END OPERATOR -->";
const AUTO_PLACEHOLDER = "_no auto-summarizer findings yet_";

const TITLE: Record<TwoSectionFile, string> = {
  likes: "Likes",
  dislikes: "Dislikes",
  boundaries: "Boundaries",
  timeline: "Timeline",
};

function twoSectionPath(avatarName: string, personId: PersonId, file: TwoSectionFile): string {
  switch (file) {
    case "likes":
      return personLikesPath(avatarName, personId);
    case "dislikes":
      return personDislikesPath(avatarName, personId);
    case "boundaries":
      return personBoundariesPath(avatarName, personId);
    case "timeline":
      return personTimelinePath(avatarName, personId);
  }
}

function defaultFactsMd(handle: string): string {
  return `<!-- facts.md schema v2 -->\n# Facts — ${handle}\n`;
}

function defaultTwoSection(file: TwoSectionFile, handle: string): string {
  return [
    `<!-- ${file}.md schema v1 -->`,
    `# ${TITLE[file]} — ${handle}`,
    "",
    BEGIN_AUTO,
    "",
    AUTO_PLACEHOLDER,
    "",
    END_AUTO,
    "",
    BEGIN_OPERATOR,
    "",
    END_OPERATOR,
    "",
  ].join("\n");
}

interface ParsedTwoSection {
  header: string; // everything from start through the newline immediately before BEGIN AUTO
  autoBlock: string; // BEGIN_AUTO ... END_AUTO inclusive
  between: string; // bytes between END_AUTO and BEGIN_OPERATOR
  operatorBlock: string; // BEGIN_OPERATOR ... END_OPERATOR inclusive
  trailer: string; // bytes after END_OPERATOR
}

function parseTwoSection(content: string): ParsedTwoSection | null {
  const autoStart = content.indexOf(BEGIN_AUTO);
  const autoEnd = content.indexOf(END_AUTO, autoStart === -1 ? 0 : autoStart);
  const operatorStart = content.indexOf(BEGIN_OPERATOR);
  const operatorEnd = content.indexOf(END_OPERATOR, operatorStart === -1 ? 0 : operatorStart);
  if (autoStart === -1 || autoEnd === -1 || operatorStart === -1 || operatorEnd === -1) {
    return null;
  }
  if (autoEnd < autoStart || operatorStart < autoEnd || operatorEnd < operatorStart) {
    return null;
  }
  return {
    header: content.slice(0, autoStart),
    autoBlock: content.slice(autoStart, autoEnd + END_AUTO.length),
    between: content.slice(autoEnd + END_AUTO.length, operatorStart),
    operatorBlock: content.slice(operatorStart, operatorEnd + END_OPERATOR.length),
    trailer: content.slice(operatorEnd + END_OPERATOR.length),
  };
}

async function readIdentitiesJson(avatarName: string, personId: PersonId): Promise<IdentitiesJson> {
  const path = personIdentitiesPath(avatarName, personId);
  if (!existsSync(path)) {
    throw new Error(`identities.json missing for person ${personId} (avatar ${avatarName})`);
  }
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw) as IdentitiesJson;
}

async function getDisplayHandle(avatarName: string, personId: PersonId): Promise<string> {
  try {
    const data = await readIdentitiesJson(avatarName, personId);
    if (data.display_name && data.display_name.length > 0) return data.display_name;
    const first = data.identities[0];
    if (first) return first.handle;
  } catch {
    // fall through
  }
  return "person";
}

async function ensurePersonDir(avatarName: string, personId: PersonId): Promise<void> {
  await mkdir(personDir(avatarName, personId), { recursive: true });
}

export async function createPersonRecord(
  avatarName: string,
  personId: PersonId,
  personHandle: string,
): Promise<void> {
  await ensurePersonDir(avatarName, personId);

  const factsPath = personFactsPath(avatarName, personId);
  if (!existsSync(factsPath)) {
    await atomicWrite(factsPath, defaultFactsMd(personHandle));
  }

  const files: TwoSectionFile[] = ["likes", "dislikes", "boundaries", "timeline"];
  for (const file of files) {
    const path = twoSectionPath(avatarName, personId, file);
    if (!existsSync(path)) {
      await atomicWrite(path, defaultTwoSection(file, personHandle));
    }
  }
}

export async function readPersonRecord(avatarName: string, personId: PersonId): Promise<PersonRecord> {
  const idPath = personIdentitiesPath(avatarName, personId);
  if (!existsSync(idPath)) {
    throw new Error(`person ${personId} not found for avatar ${avatarName}`);
  }
  const identities_json = await readFile(idPath, "utf8");
  const handle = await getDisplayHandle(avatarName, personId);

  const factsPath = personFactsPath(avatarName, personId);
  const facts_md = existsSync(factsPath) ? await readFile(factsPath, "utf8") : defaultFactsMd(handle);
  const facts = parseFacts(facts_md);

  const likes_md = await readTwoSection(avatarName, personId, "likes");
  const dislikes_md = await readTwoSection(avatarName, personId, "dislikes");
  const boundaries_md = await readTwoSection(avatarName, personId, "boundaries");
  const timeline_md = await readTwoSection(avatarName, personId, "timeline");

  return {
    identities_json,
    facts_md,
    facts,
    likes_md,
    dislikes_md,
    boundaries_md,
    timeline_md,
  };
}

export async function addFact(avatarName: string, personId: PersonId, fact: Fact): Promise<void> {
  // Banlist gate (case-insensitive substring on incoming.v).
  const lowerV = fact.v.toLowerCase();
  for (const term of FACT_BANLIST) {
    if (lowerV.includes(term)) {
      throw new Error(`fact rejected by banlist: ${JSON.stringify(fact.v)} contains "${term}"`);
    }
  }

  await ensurePersonDir(avatarName, personId);
  const handle = await getDisplayHandle(avatarName, personId);
  const factsPath = personFactsPath(avatarName, personId);
  const existing = existsSync(factsPath) ? parseFacts(await readFile(factsPath, "utf8")) : [];
  const next = [...existing, fact];
  await atomicWrite(factsPath, renderFacts(handle, next));
}

export async function updateFactStatus(
  avatarName: string,
  personId: PersonId,
  factKey: string,
  status: "active" | "superseded" | "aging",
  supersededBy?: string,
): Promise<void> {
  if (status === "superseded" && (!supersededBy || supersededBy.length === 0)) {
    throw new Error("supersededBy is required when status === 'superseded'");
  }

  const factsPath = personFactsPath(avatarName, personId);
  if (!existsSync(factsPath)) {
    throw new Error(`facts.md missing for person ${personId}`);
  }
  const handle = await getDisplayHandle(avatarName, personId);
  const facts = parseFacts(await readFile(factsPath, "utf8"));

  const idx = facts.findIndex((f) => `${f.k}:${f.v.trim().toLowerCase()}` === factKey);
  if (idx === -1) {
    throw new Error(`fact not found: ${factKey}`);
  }
  const current = facts[idx]!;
  const updated: Fact = {
    ...current,
    status,
    ...(status === "superseded" && supersededBy !== undefined ? { superseded_by: supersededBy } : {}),
  };
  // Strip superseded_by when transitioning out of superseded.
  if (status !== "superseded") {
    delete updated.superseded_by;
  }
  const nextFacts = [...facts.slice(0, idx), updated, ...facts.slice(idx + 1)];
  await atomicWrite(factsPath, renderFacts(handle, nextFacts));
}

export async function readTwoSection(
  avatarName: string,
  personId: PersonId,
  file: TwoSectionFile,
): Promise<string> {
  const path = twoSectionPath(avatarName, personId, file);
  if (!existsSync(path)) {
    const handle = await getDisplayHandle(avatarName, personId);
    return defaultTwoSection(file, handle);
  }
  return readFile(path, "utf8");
}

export async function editOperatorBlock(
  avatarName: string,
  personId: PersonId,
  file: TwoSectionFile,
  content: string,
): Promise<void> {
  await ensurePersonDir(avatarName, personId);
  const path = twoSectionPath(avatarName, personId, file);
  const handle = await getDisplayHandle(avatarName, personId);
  const existing = existsSync(path) ? await readFile(path, "utf8") : defaultTwoSection(file, handle);

  const parsed = parseTwoSection(existing);
  const newOperator = `${BEGIN_OPERATOR}\n${content}${END_OPERATOR}`;
  if (!parsed) {
    // Existing content is malformed — rebuild from a fresh template, preserving requested operator.
    const fresh = parseTwoSection(defaultTwoSection(file, handle));
    if (!fresh) {
      throw new Error("internal: default two-section template failed to parse");
    }
    const next = fresh.header + fresh.autoBlock + fresh.between + newOperator + fresh.trailer;
    await atomicWrite(path, next);
    return;
  }

  const next = parsed.header + parsed.autoBlock + parsed.between + newOperator + parsed.trailer;
  await atomicWrite(path, next);
}

/**
 * Replaces the AUTO block of a two-section file. Despite the name `appendAutoBlock`, the
 * semantics are REPLACE (matches render-persona.ts). The OPERATOR block is preserved
 * byte-for-byte. Phase 3 has no auto-summarizer; this exists for the operator-tooling tests
 * and Phase 5.5 future use.
 */
export async function appendAutoBlock(
  avatarName: string,
  personId: PersonId,
  file: TwoSectionFile,
  content: string,
): Promise<void> {
  await ensurePersonDir(avatarName, personId);
  const path = twoSectionPath(avatarName, personId, file);
  const handle = await getDisplayHandle(avatarName, personId);
  const existing = existsSync(path) ? await readFile(path, "utf8") : defaultTwoSection(file, handle);

  const parsed = parseTwoSection(existing);
  const newAuto = `${BEGIN_AUTO}\n${content}${END_AUTO}`;
  if (!parsed) {
    const fresh = parseTwoSection(defaultTwoSection(file, handle));
    if (!fresh) {
      throw new Error("internal: default two-section template failed to parse");
    }
    const next = fresh.header + newAuto + fresh.between + fresh.operatorBlock + fresh.trailer;
    await atomicWrite(path, next);
    return;
  }

  const next = parsed.header + newAuto + parsed.between + parsed.operatorBlock + parsed.trailer;
  await atomicWrite(path, next);
}
