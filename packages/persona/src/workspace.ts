// packages/persona/src/workspace.ts
// Resolves filesystem paths under ~/.personae/ for the current operator.

import { homedir } from "node:os";
import { join } from "node:path";

export function workspaceRoot(): string {
  return process.env.PERSONAE_HOME ?? join(homedir(), ".personae");
}

export function avatarsRoot(): string {
  return join(workspaceRoot(), "avatars");
}

export function avatarDir(avatarName: string): string {
  return join(avatarsRoot(), avatarName);
}

export function personaPath(avatarName: string): string {
  return join(avatarDir(avatarName), "persona.md");
}

export function voicePath(avatarName: string): string {
  return join(avatarDir(avatarName), "voice.md");
}

export function fluxPath(avatarName: string): string {
  return join(avatarDir(avatarName), "flux.md");
}

export function identityPath(avatarName: string): string {
  return join(avatarDir(avatarName), "identity.json");
}

export function configPath(): string {
  return join(workspaceRoot(), "config.json");
}

export function dbPath(): string {
  return join(workspaceRoot(), "db.sqlite");
}

export function eventsPath(avatarName: string): string {
  return join(avatarDir(avatarName), "events.jsonl");
}

export function memoryJsonlPath(avatarName: string): string {
  return join(avatarDir(avatarName), "memory.jsonl");
}

export function memoryMdPath(avatarName: string): string {
  return join(avatarDir(avatarName), "memory.md");
}

export function statePath(avatarName: string): string {
  return join(avatarDir(avatarName), "state.json");
}

export function assetsDir(avatarName: string): string {
  return join(avatarDir(avatarName), "assets");
}

export function assetsIndexPath(avatarName: string): string {
  return join(assetsDir(avatarName), "index.jsonl");
}

export function assetFilePath(avatarName: string, filename: string): string {
  return join(assetsDir(avatarName), filename);
}
