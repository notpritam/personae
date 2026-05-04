// packages/persona/src/ids.ts
// Shared ULID-style id generator. Time-prefix + base36 random; configurable prefix.

export function newPrefixedId(prefix: string): string {
  const time = Date.now().toString(36).padStart(8, "0");
  const rand = Array.from({ length: 14 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  return prefix + (time + rand).slice(0, 22);
}
