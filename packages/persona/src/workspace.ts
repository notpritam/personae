// packages/persona/src/workspace.ts
// Resolves filesystem paths under ~/.personae/ for the current operator.

import { homedir } from "node:os";
import { join } from "node:path";

const ROOT_ENV = process.env.PERSONAE_HOME;

export function workspaceRoot(): string {
  return ROOT_ENV ?? join(homedir(), ".personae");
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
