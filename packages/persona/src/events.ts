// packages/persona/src/events.ts
// CRUD on events.jsonl. Atomic writes via atomicWrite helper.

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Event } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { renderPersonaMd } from "./render-persona.js";
import { eventsPath } from "./workspace.js";

const ID_PREFIX = "evt_";

function newId(): string {
  // ULID-ish: 8 chars time + 14 chars random; prefix prepended.
  const time = Date.now().toString(36).padStart(8, "0");
  const rand = Array.from({ length: 14 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  return ID_PREFIX + (time + rand).slice(0, 22);
}

export interface EventInput {
  date: string;
  title: string;
  description?: string;
  location?: string;
  asset_id?: string;
  mood_at_time?: string;
  include_in_persona_md?: boolean;
}

async function readAll(name: string): Promise<Event[]> {
  const path = eventsPath(name);
  if (!existsSync(path)) return [];
  const raw = await readFile(path, "utf8");
  return raw
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Event);
}

async function writeAll(name: string, events: Event[]): Promise<void> {
  const path = eventsPath(name);
  await mkdir(dirname(path), { recursive: true });
  const content = events.map((e) => JSON.stringify(e)).join("\n") + (events.length > 0 ? "\n" : "");
  await atomicWrite(path, content);
}

export async function listEvents(name: string): Promise<Event[]> {
  const all = await readAll(name);
  return [...all].sort((a, b) => a.date.localeCompare(b.date));
}

export async function addEvent(name: string, input: EventInput): Promise<Event> {
  if (input.title.length < 1 || input.title.length > 120) throw new Error("title must be 1-120 chars");
  const now = new Date().toISOString();
  const evt: Event = {
    id: newId(),
    date: input.date,
    title: input.title,
    description: input.description ?? "",
    include_in_persona_md: input.include_in_persona_md ?? false,
    created_at: now,
    updated_at: now,
    ...(input.location !== undefined ? { location: input.location } : {}),
    ...(input.asset_id !== undefined ? { asset_id: input.asset_id } : {}),
    ...(input.mood_at_time !== undefined ? { mood_at_time: input.mood_at_time } : {}),
  };
  const all = await readAll(name);
  await writeAll(name, [...all, evt]);
  if (evt.include_in_persona_md === true) await renderPersonaMd(name);
  return evt;
}

export async function updateEvent(name: string, id: string, patch: Partial<EventInput>): Promise<Event> {
  const all = await readAll(name);
  const idx = all.findIndex((e) => e.id === id);
  if (idx === -1) throw new Error(`event ${id} not found`);
  const existing = all[idx]!;
  const updated: Event = {
    ...existing,
    ...patch,
    id: existing.id,
    created_at: existing.created_at,
    updated_at: new Date().toISOString(),
  };
  all[idx] = updated;
  await writeAll(name, all);
  if (existing.include_in_persona_md === true || updated.include_in_persona_md === true) {
    await renderPersonaMd(name);
  }
  return updated;
}

export async function deleteEvent(name: string, id: string): Promise<void> {
  const all = await readAll(name);
  const target = all.find((e) => e.id === id);
  const next = all.filter((e) => e.id !== id);
  if (next.length === all.length) throw new Error(`event ${id} not found`);
  await writeAll(name, next);
  if (target?.include_in_persona_md === true) await renderPersonaMd(name);
}
