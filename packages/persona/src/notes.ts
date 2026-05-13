// packages/persona/src/notes.ts
// Free-text operator-authored notes per person. Stored as plain markdown at
// people/<person_id>/notes.md. Distinct from facts.md / likes.md / etc which
// have AUTO+OPERATOR sections and AI-extractable schemas — notes.md is just
// the operator's scratchpad.

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { PersonId } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { personDir } from "./workspace.js";

function notesPath(avatarName: string, personId: PersonId): string {
  return join(personDir(avatarName, personId), "notes.md");
}

export async function readNotes(avatarName: string, personId: PersonId): Promise<string> {
  const path = notesPath(avatarName, personId);
  if (!existsSync(path)) return "";
  return readFile(path, "utf8");
}

export async function writeNotes(avatarName: string, personId: PersonId, body: string): Promise<void> {
  const path = notesPath(avatarName, personId);
  await mkdir(dirname(path), { recursive: true });
  await atomicWrite(path, body);
}
