// packages/extension-bridge/src/secret.ts
// Generates the 32-byte shared HMAC secret as a 64-char hex string.

import { randomBytes } from "node:crypto";

export function generateSecret(): string {
  return randomBytes(32).toString("hex");
}
