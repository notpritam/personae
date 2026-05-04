// packages/persona/src/state.ts
// CRUD on state.json — single-document daily state for an avatar.

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { AvatarState } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { statePath } from "./workspace.js";

const MAX_FIELD_CHARS = 200;

export interface StatePatch {
  mood?: string | null;
  activity?: string | null;
  location?: string | null;
}

function defaultState(): AvatarState {
  return {
    schema_version: 1,
    mood: null,
    activity: null,
    location: null,
    last_updated: new Date().toISOString(),
  };
}

export async function readState(name: string): Promise<AvatarState> {
  const path = statePath(name);
  if (!existsSync(path)) return defaultState();
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw) as AvatarState;
}

function validateField(name: string, value: string | null | undefined): void {
  if (value === null || value === undefined) return;
  if (value.length > MAX_FIELD_CHARS) {
    throw new Error(`${name} must be 0-${MAX_FIELD_CHARS} chars (got ${value.length})`);
  }
}

export async function updateState(name: string, patch: StatePatch): Promise<AvatarState> {
  validateField("mood", patch.mood);
  validateField("activity", patch.activity);
  validateField("location", patch.location);
  const path = statePath(name);
  await mkdir(dirname(path), { recursive: true });
  const current = await readState(name);
  const next: AvatarState = {
    schema_version: 1,
    mood: patch.mood !== undefined ? patch.mood : current.mood,
    activity: patch.activity !== undefined ? patch.activity : current.activity,
    location: patch.location !== undefined ? patch.location : current.location,
    last_updated: new Date().toISOString(),
  };
  await atomicWrite(path, JSON.stringify(next, null, 2) + "\n");
  return next;
}
