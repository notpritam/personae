// extension/src/shared/storage.ts
// Type-safe wrapper around chrome.storage.local for the small set of values we persist.

import { log } from "./logger.js";

const KEYS = { secret: "secret" } as const;

export async function getSecret(): Promise<string | null> {
  const { [KEYS.secret]: s } = await chrome.storage.local.get(KEYS.secret);
  const secret = typeof s === "string" && s.length > 0 ? s : null;
  log.info("storage: secret " + (secret ? "found" : "missing"));
  return secret;
}

export async function setSecret(secret: string): Promise<void> {
  await chrome.storage.local.set({ [KEYS.secret]: secret });
}

export async function clearSecret(): Promise<void> {
  await chrome.storage.local.remove(KEYS.secret);
}
