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

export function identityMapPath(avatarName: string): string {
  return join(avatarDir(avatarName), "identity_map.jsonl");
}

export function peopleDir(avatarName: string): string {
  return join(avatarDir(avatarName), "people");
}

export function personDir(avatarName: string, personId: string): string {
  return join(peopleDir(avatarName), personId);
}

export function personIdentitiesPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "identities.json");
}

export function personFactsPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "facts.md");
}

export function personLikesPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "likes.md");
}

export function personDislikesPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "dislikes.md");
}

export function personBoundariesPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "boundaries.md");
}

export function personTimelinePath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "timeline.md");
}

export function personTraceLogPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "trace_log.jsonl");
}

export function personValidatorLogPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "validator_log.jsonl");
}

export function personLearnedPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "learned.md");
}

export function personControlsPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "controls.json");
}

export function personCommentsPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "comments.jsonl");
}

export function avatarLearnedRulesPath(avatarName: string): string {
  return join(avatarDir(avatarName), "learned_rules.md");
}

export function avatarPendingRulesPath(avatarName: string): string {
  return join(avatarDir(avatarName), "pending_rules.md");
}

export function avatarLearningsLogPath(avatarName: string): string {
  return join(avatarDir(avatarName), "events", "learnings.jsonl");
}

export function platformsDir(avatarName: string): string {
  return join(avatarDir(avatarName), "platforms");
}

export function platformHandleDir(avatarName: string, platform: string, handle: string): string {
  // Sanitize handle for filesystem — replace any "/" or "\" with "_"
  const safe = handle.replaceAll(/[/\\]/g, "_");
  return join(platformsDir(avatarName), platform, safe);
}

export function platformChatPath(avatarName: string, platform: string, handle: string): string {
  return join(platformHandleDir(avatarName, platform, handle), "chat.jsonl");
}

export function platformStatePath(avatarName: string, platform: string, handle: string): string {
  return join(platformHandleDir(avatarName, platform, handle), "state.json");
}

export function platformPostsDir(avatarName: string, platform: string): string {
  return join(platformsDir(avatarName), platform, "_posts");
}

export function postDir(avatarName: string, platform: string, postId: string): string {
  // postId is base32-hashed and already filesystem-safe.
  return join(platformPostsDir(avatarName, platform), postId);
}

export function postMetadataPath(avatarName: string, platform: string, postId: string): string {
  return join(postDir(avatarName, platform, postId), "metadata.json");
}

export function postContextPath(avatarName: string, platform: string, postId: string): string {
  return join(postDir(avatarName, platform, postId), "context.md");
}

export function postCommentsPath(avatarName: string, platform: string, postId: string): string {
  return join(postDir(avatarName, platform, postId), "comments.jsonl");
}

export function postStatePath(avatarName: string, platform: string, postId: string): string {
  return join(postDir(avatarName, platform, postId), "state.json");
}

export function mergedArchiveDir(avatarName: string, mergeStamp: string): string {
  return join(peopleDir(avatarName), "_merged", mergeStamp);
}

export function extensionSecretPath(): string {
  return join(workspaceRoot(), "extension_secret");
}
