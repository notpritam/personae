// packages/persona/src/character-memory.ts
// CRUD on memory.jsonl (canonical) + memory.md (rendered human view).
// Operator-authored character self-knowledge — distinct from per-user memory (Phase 3).

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { MemoryCategory, MemoryEntry } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { renderPersonaMd } from "./render-persona.js";
import { memoryJsonlPath, memoryMdPath } from "./workspace.js";

const ID_PREFIX = "mem_";
const VALID_CATEGORIES: readonly MemoryCategory[] = [
  "personality",
  "preferences",
  "relationships",
  "backstory_beats",
  "skills",
  "fears",
  "goals",
  "other",
];

const CATEGORY_DISPLAY: Record<MemoryCategory, string> = {
  personality: "Personality",
  preferences: "Preferences",
  relationships: "Relationships",
  backstory_beats: "Backstory beats",
  skills: "Skills",
  fears: "Fears",
  goals: "Goals",
  other: "Other",
};

function newId(): string {
  const time = Date.now().toString(36).padStart(8, "0");
  const rand = Array.from({ length: 14 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  return ID_PREFIX + (time + rand).slice(0, 22);
}

export interface MemoryEntryInput {
  category: MemoryCategory;
  key: string;
  value: string;
  context?: string;
  include_in_persona_md?: boolean;
}

async function readJsonl(name: string): Promise<MemoryEntry[]> {
  const path = memoryJsonlPath(name);
  if (!existsSync(path)) return [];
  const raw = await readFile(path, "utf8");
  return raw
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as MemoryEntry);
}

async function writeJsonl(name: string, entries: MemoryEntry[]): Promise<void> {
  const path = memoryJsonlPath(name);
  await mkdir(dirname(path), { recursive: true });
  const content = entries.map((e) => JSON.stringify(e)).join("\n") + (entries.length > 0 ? "\n" : "");
  await atomicWrite(path, content);
}

function renderMd(entries: MemoryEntry[]): string {
  const lines: string[] = [
    "<!-- memory.md schema v1 -->",
    "<!-- Auto-generated from memory.jsonl. Operator-authored character self-knowledge. -->",
    "",
    "# Memory",
    "",
  ];
  for (const cat of VALID_CATEGORIES) {
    const inCat = entries
      .filter((e) => e.category === cat)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    if (inCat.length === 0) continue;
    lines.push(`## ${CATEGORY_DISPLAY[cat]}`, "");
    for (const e of inCat) {
      lines.push(`- **${e.key}**: ${e.value}`);
      if (e.context !== undefined && e.context.length > 0) {
        lines.push(`  *context: ${e.context}*`);
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

async function rerenderMd(name: string, entries: MemoryEntry[]): Promise<void> {
  const path = memoryMdPath(name);
  await mkdir(dirname(path), { recursive: true });
  await atomicWrite(path, renderMd(entries));
}

function validateInput(input: MemoryEntryInput): void {
  if (!VALID_CATEGORIES.includes(input.category)) {
    throw new Error(`invalid category: ${input.category}`);
  }
  if (input.key.length < 1 || input.key.length > 100) throw new Error("key must be 1-100 chars");
  if (input.value.length < 1 || input.value.length > 1000) throw new Error("value must be 1-1000 chars");
  if (input.context !== undefined && input.context.length > 500)
    throw new Error("context must be 0-500 chars");
}

export async function listMemory(name: string): Promise<MemoryEntry[]> {
  return readJsonl(name);
}

export async function addMemoryEntry(name: string, input: MemoryEntryInput): Promise<MemoryEntry> {
  validateInput(input);
  const now = new Date().toISOString();
  const entry: MemoryEntry = {
    id: newId(),
    category: input.category,
    key: input.key,
    value: input.value,
    include_in_persona_md: input.include_in_persona_md ?? false,
    created_at: now,
    updated_at: now,
    ...(input.context !== undefined ? { context: input.context } : {}),
  };
  const all = await readJsonl(name);
  const next = [...all, entry];
  await writeJsonl(name, next);
  await rerenderMd(name, next);
  if (entry.include_in_persona_md === true) await renderPersonaMd(name);
  return entry;
}

export async function updateMemoryEntry(
  name: string,
  id: string,
  patch: Partial<MemoryEntryInput>,
): Promise<MemoryEntry> {
  const all = await readJsonl(name);
  const idx = all.findIndex((e) => e.id === id);
  if (idx === -1) throw new Error(`memory entry ${id} not found`);
  const existing = all[idx]!;
  // Validate the merged shape if patch touches validated fields.
  const merged: MemoryEntryInput = {
    category: patch.category ?? existing.category,
    key: patch.key ?? existing.key,
    value: patch.value ?? existing.value,
    ...(patch.context !== undefined
      ? { context: patch.context }
      : existing.context !== undefined
        ? { context: existing.context }
        : {}),
  };
  validateInput(merged);
  const updated: MemoryEntry = {
    ...existing,
    ...patch,
    id: existing.id,
    created_at: existing.created_at,
    updated_at: new Date().toISOString(),
  };
  all[idx] = updated;
  await writeJsonl(name, all);
  await rerenderMd(name, all);
  if (existing.include_in_persona_md === true || updated.include_in_persona_md === true) {
    await renderPersonaMd(name);
  }
  return updated;
}

export async function deleteMemoryEntry(name: string, id: string): Promise<void> {
  const all = await readJsonl(name);
  const target = all.find((e) => e.id === id);
  const next = all.filter((e) => e.id !== id);
  if (next.length === all.length) throw new Error(`memory entry ${id} not found`);
  await writeJsonl(name, next);
  await rerenderMd(name, next);
  if (target?.include_in_persona_md === true) await renderPersonaMd(name);
}
