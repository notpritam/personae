// extension/src/shared/storage.ts
// Type-safe wrapper around chrome.storage.local for the small set of values we persist.

const KEYS = { secret: "secret" } as const;

export async function getSecret(): Promise<string | null> {
  const { [KEYS.secret]: s } = await chrome.storage.local.get(KEYS.secret);
  return typeof s === "string" && s.length > 0 ? s : null;
}

export async function setSecret(secret: string): Promise<void> {
  await chrome.storage.local.set({ [KEYS.secret]: secret });
}

export async function clearSecret(): Promise<void> {
  await chrome.storage.local.remove(KEYS.secret);
}
