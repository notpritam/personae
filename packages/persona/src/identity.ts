// packages/persona/src/identity.ts
// Identity layer: maps (platform, handle) -> person_id per avatar. JSONL is canonical, SQLite is cache.

import type Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  asPersonId,
  type IdentitiesJson,
  type IdentityMapEntry,
  type PersonId,
  type Platform,
} from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { newPrefixedId } from "./ids.js";
import { identityMapPath, personIdentitiesPath } from "./workspace.js";

let _db: Database.Database | null = null;

export function setIdentityDb(db: Database.Database): void {
  _db = db;
}

export function getIdentityDb(): Database.Database {
  if (!_db) throw new Error("Identity DB not initialized — call setIdentityDb() first");
  return _db;
}

interface IdentityIndexRow {
  person_id: string;
}

export async function resolveIdentity(
  avatarName: string,
  platform: Platform,
  handle: string,
): Promise<PersonId | null> {
  const db = getIdentityDb();
  const row = db
    .prepare<
      [string, string, string],
      IdentityIndexRow
    >("SELECT person_id FROM identity_index WHERE avatar_id = ? AND platform = ? AND handle = ?")
    .get(avatarName, platform, handle);
  return row ? asPersonId(row.person_id) : null;
}

async function appendIdentityMap(avatarName: string, entry: IdentityMapEntry): Promise<void> {
  const path = identityMapPath(avatarName);
  await mkdir(dirname(path), { recursive: true });
  const existing = existsSync(path) ? await readFile(path, "utf8") : "";
  const next = existing + JSON.stringify(entry) + "\n";
  await atomicWrite(path, next);
}

async function readIdentitiesJson(avatarName: string, personId: PersonId): Promise<IdentitiesJson | null> {
  const path = personIdentitiesPath(avatarName, personId);
  if (!existsSync(path)) return null;
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw) as IdentitiesJson;
}

async function writeIdentitiesJson(
  avatarName: string,
  personId: PersonId,
  data: IdentitiesJson,
): Promise<void> {
  const path = personIdentitiesPath(avatarName, personId);
  await mkdir(dirname(path), { recursive: true });
  await atomicWrite(path, JSON.stringify(data, null, 2) + "\n");
}

export async function createPerson(
  avatarName: string,
  platform: Platform,
  handle: string,
): Promise<PersonId> {
  const existing = await resolveIdentity(avatarName, platform, handle);
  if (existing) return existing;

  const personId = asPersonId(newPrefixedId("prs_"));
  const linkedAt = new Date().toISOString();
  const entry: IdentityMapEntry = { platform, handle, person_id: personId, linked_at: linkedAt };

  // Contended write goes through SQLite first. If we lose the race (UNIQUE
  // constraint), someone else already created this person — re-resolve and
  // return their id without touching JSONL files.
  const db = getIdentityDb();
  try {
    db.prepare(
      "INSERT INTO identity_index (avatar_id, platform, handle, person_id, linked_at) VALUES (?, ?, ?, ?, ?)",
    ).run(avatarName, platform, handle, personId, linkedAt);
  } catch (e) {
    if (e instanceof Error && /UNIQUE constraint failed/i.test(e.message)) {
      const winner = await resolveIdentity(avatarName, platform, handle);
      if (winner) return winner;
    }
    throw e;
  }

  // We won the race — write the canonical JSONL files.
  await appendIdentityMap(avatarName, entry);
  const identities: IdentitiesJson = {
    person_id: personId,
    identities: [{ platform, handle, linked_at: linkedAt }],
  };
  await writeIdentitiesJson(avatarName, personId, identities);

  return personId;
}

export async function addIdentity(
  avatarName: string,
  personId: PersonId,
  platform: Platform,
  handle: string,
): Promise<void> {
  const existing = await resolveIdentity(avatarName, platform, handle);
  if (existing) {
    if (existing === personId) return; // idempotent no-op
    throw new Error(
      `(${platform}, ${handle}) already linked to ${existing}; refusing to relink to ${personId}`,
    );
  }

  const current = await readIdentitiesJson(avatarName, personId);
  if (!current) throw new Error(`person ${personId} not found for avatar ${avatarName}`);

  const linkedAt = new Date().toISOString();
  const entry: IdentityMapEntry = { platform, handle, person_id: personId, linked_at: linkedAt };

  await appendIdentityMap(avatarName, entry);

  const db = getIdentityDb();
  db.prepare(
    "INSERT INTO identity_index (avatar_id, platform, handle, person_id, linked_at) VALUES (?, ?, ?, ?, ?)",
  ).run(avatarName, platform, handle, personId, linkedAt);

  const updated: IdentitiesJson = {
    ...current,
    identities: [...current.identities, { platform, handle, linked_at: linkedAt }],
  };
  await writeIdentitiesJson(avatarName, personId, updated);
}

export async function identitiesOf(avatarName: string, personId: PersonId): Promise<IdentityMapEntry[]> {
  const current = await readIdentitiesJson(avatarName, personId);
  if (!current) return [];
  return current.identities.map((e) => ({
    platform: e.platform,
    handle: e.handle,
    person_id: personId,
    linked_at: e.linked_at,
  }));
}
