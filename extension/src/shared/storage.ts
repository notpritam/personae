// extension/src/shared/storage.ts
// Typed wrapper around chrome.storage.local for the small set of values we
// persist. All keys are namespaced under `personae:*` to avoid colliding
// with other extensions or third-party scripts that might share the same
// storage area.

import { log } from "./logger.js";

const KEYS = { secret: "personae:secret" } as const;
const LEGACY_SECRET_KEY = "secret";

export async function getSecret(): Promise<string | null> {
  const { [KEYS.secret]: namespaced, [LEGACY_SECRET_KEY]: legacy } = await chrome.storage.local.get([
    KEYS.secret,
    LEGACY_SECRET_KEY,
  ]);
  const fromNamespaced = typeof namespaced === "string" && namespaced.length > 0 ? namespaced : null;
  const fromLegacy = typeof legacy === "string" && legacy.length > 0 ? legacy : null;
  const secret = fromNamespaced ?? fromLegacy;
  // Migrate on first read: promote the legacy `secret` key to `personae:secret`
  // and drop the old key. Idempotent — if both keys exist with the same value,
  // we still clear the legacy slot.
  if (fromLegacy !== null && fromNamespaced === null) {
    await chrome.storage.local.set({ [KEYS.secret]: fromLegacy });
    await chrome.storage.local.remove(LEGACY_SECRET_KEY);
    log.info("storage: migrated legacy secret key to personae:secret");
  }
  log.info("storage: secret " + (secret ? "found" : "missing"));
  return secret;
}

export async function setSecret(secret: string): Promise<void> {
  await chrome.storage.local.set({ [KEYS.secret]: secret });
}

export async function clearSecret(): Promise<void> {
  await chrome.storage.local.remove(KEYS.secret);
}
