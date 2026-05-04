// packages/persona/src/repo.ts
// CRUD on persona.md / voice.md / flux.md / identity.json files for an avatar.

import { mkdir, readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import type { IdentityJson, PersonaInput } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { validatePersonaInput } from "./validate.js";
import {
  defaultFluxMarkdown,
  defaultIdentityJson,
  defaultPersonaMarkdown,
  defaultVoiceMarkdown,
} from "./templates.js";
import { avatarDir, avatarsRoot, fluxPath, identityPath, personaPath, voicePath } from "./workspace.js";

export interface AvatarBundle {
  identity: IdentityJson;
  persona: string;
  voice: string;
  flux: string;
}

export interface AvatarSummary {
  name: string;
  tagline: string;
  created_at: string;
  updated_at: string;
}

export interface UpdateAvatarPatch {
  tagline?: string;
  persona?: string;
  voice?: string;
  flux?: string;
}

export async function createAvatar(input: PersonaInput): Promise<AvatarBundle> {
  const v = validatePersonaInput(input);
  if (!v.success) throw new Error(`Invalid persona input: ${v.error.message}`);
  const dir = avatarDir(input.name);
  if (existsSync(dir)) throw new Error(`Avatar "${input.name}" already exists at ${dir}`);
  await mkdir(dir, { recursive: true });
  const identity = defaultIdentityJson(input, "America/Los_Angeles", "en-US");
  await atomicWrite(personaPath(input.name), defaultPersonaMarkdown(input));
  await atomicWrite(voicePath(input.name), defaultVoiceMarkdown());
  await atomicWrite(fluxPath(input.name), defaultFluxMarkdown());
  await atomicWrite(identityPath(input.name), JSON.stringify(identity, null, 2) + "\n");
  return {
    identity,
    persona: defaultPersonaMarkdown(input),
    voice: defaultVoiceMarkdown(),
    flux: defaultFluxMarkdown(),
  };
}

export async function readAvatar(name: string): Promise<AvatarBundle> {
  const [identityRaw, persona, voice, flux] = await Promise.all([
    readFile(identityPath(name), "utf8"),
    readFile(personaPath(name), "utf8"),
    readFile(voicePath(name), "utf8"),
    readFile(fluxPath(name), "utf8"),
  ]);
  return { identity: JSON.parse(identityRaw) as IdentityJson, persona, voice, flux };
}

export async function listAvatars(): Promise<AvatarSummary[]> {
  const root = avatarsRoot();
  if (!existsSync(root)) return [];
  const entries = await readdir(root, { withFileTypes: true });
  const avatars: AvatarSummary[] = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    try {
      const id: IdentityJson = JSON.parse(await readFile(identityPath(e.name), "utf8"));
      avatars.push({
        name: id.name,
        tagline: id.tagline,
        created_at: id.created_at,
        updated_at: id.updated_at,
      });
    } catch {
      // skip directories without a valid identity.json
    }
  }
  return avatars;
}

export async function updateAvatar(name: string, patch: UpdateAvatarPatch): Promise<AvatarBundle> {
  const current = await readAvatar(name);
  const updated: IdentityJson = {
    ...current.identity,
    tagline: patch.tagline ?? current.identity.tagline,
    updated_at: new Date().toISOString(),
  };
  await atomicWrite(identityPath(name), JSON.stringify(updated, null, 2) + "\n");
  if (patch.persona) await atomicWrite(personaPath(name), patch.persona);
  if (patch.voice) await atomicWrite(voicePath(name), patch.voice);
  if (patch.flux) await atomicWrite(fluxPath(name), patch.flux);
  return readAvatar(name);
}
