// packages/persona/src/profile.ts
// Per-person profile.json — display_name, avatar_url, first_seen_ts,
// last_seen_ts, msg_count, last_preview. Lives alongside identities.json
// at ~/.personae/avatars/<a>/people/<person_id>/profile.json.

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { PersonId } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { personDir } from "./workspace.js";

export interface FanProfile {
  schema_version: 1;
  person_id: string;
  display_name: string;
  avatar_url?: string;
  first_seen_ts: string;
  last_seen_ts: string;
  msg_count: number;
  last_preview?: string;
}

function profilePath(avatarName: string, personId: PersonId): string {
  return join(personDir(avatarName, personId), "profile.json");
}

export async function readProfile(avatarName: string, personId: PersonId): Promise<FanProfile | null> {
  const path = profilePath(avatarName, personId);
  if (!existsSync(path)) return null;
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw) as FanProfile;
}

export async function writeProfile(
  avatarName: string,
  personId: PersonId,
  profile: FanProfile,
): Promise<void> {
  const path = profilePath(avatarName, personId);
  await mkdir(dirname(path), { recursive: true });
  await atomicWrite(path, JSON.stringify(profile, null, 2) + "\n");
}

export async function upsertProfile(
  avatarName: string,
  personId: PersonId,
  patch: Partial<Omit<FanProfile, "schema_version" | "person_id">>,
): Promise<FanProfile> {
  const existing = await readProfile(avatarName, personId);
  const now = new Date().toISOString();
  const next: FanProfile = {
    schema_version: 1,
    person_id: personId,
    display_name: patch.display_name ?? existing?.display_name ?? "",
    first_seen_ts: existing?.first_seen_ts ?? patch.first_seen_ts ?? now,
    last_seen_ts: patch.last_seen_ts ?? existing?.last_seen_ts ?? now,
    msg_count: patch.msg_count ?? existing?.msg_count ?? 0,
  };
  if (patch.avatar_url !== undefined) next.avatar_url = patch.avatar_url;
  else if (existing?.avatar_url !== undefined) next.avatar_url = existing.avatar_url;
  if (patch.last_preview !== undefined) next.last_preview = patch.last_preview;
  else if (existing?.last_preview !== undefined) next.last_preview = existing.last_preview;
  await writeProfile(avatarName, personId, next);
  return next;
}
