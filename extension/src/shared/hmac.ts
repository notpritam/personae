// extension/src/shared/hmac.ts
// Browser-compatible HMAC-SHA256 envelope sign/verify using Web Crypto API.
// Mirrors @personae/extension-bridge/src/auth.ts but replaces node:crypto with SubtleCrypto.

import { parseMessage } from "@personae/extension-bridge";
import type { WsMessage } from "@personae/extension-bridge";

export interface Envelope {
  seq: number;
  sig: string;
  payload: WsMessage;
}

async function importKey(secret: string): Promise<CryptoKey> {
  const raw = new TextEncoder().encode(secret);
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function macOver(seq: number, payload: WsMessage, secret: string): Promise<string> {
  const canonical = JSON.stringify({ seq, payload });
  const key = await importKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function signEnvelopeBrowser(
  input: { seq: number; payload: WsMessage },
  secret: string,
): Promise<Envelope> {
  return {
    seq: input.seq,
    payload: input.payload,
    sig: await macOver(input.seq, input.payload, secret),
  };
}

export async function verifyEnvelopeBrowser(
  env: Envelope,
  secret: string,
): Promise<{ seq: number; payload: WsMessage } | null> {
  if (typeof env?.sig !== "string" || env.sig.length === 0) return null;
  // Match server-side semantics (see packages/extension-bridge/src/auth.ts):
  // compute HMAC over the AS-RECEIVED payload object so wire-order insertion
  // is preserved. Validating with zod first would yield a schema-ordered
  // object whose canonical JSON diverges from the server's, producing a
  // spurious auth_failed kick whenever the server constructs payloads with
  // optional fields in non-schema order.
  const canonical = JSON.stringify({ seq: env.seq, payload: env.payload });
  const key = await importKey(secret);
  const sigBytes = hexToBytes(env.sig);
  if (sigBytes === null) return null;
  const ok = await crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(canonical));
  if (!ok) return null;
  const parsed = parseMessage(env.payload);
  if (!parsed.success) return null;
  return { seq: env.seq, payload: parsed.data };
}

function hexToBytes(hex: string): ArrayBuffer | null {
  if (hex.length % 2 !== 0) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    const byte = parseInt(hex.slice(i, i + 2), 16);
    if (isNaN(byte)) return null;
    bytes[i / 2] = byte;
  }
  return bytes.buffer as ArrayBuffer;
}
