// packages/extension-bridge/src/auth.ts
// HMAC-SHA256 envelope sign/verify. Constant-time hex compare. Payload validated via parseMessage on verify.

import { createHmac, timingSafeEqual } from "node:crypto";
import { parseMessage, type WsMessage } from "./messages.js";

export interface Envelope {
  seq: number;
  sig: string;
  payload: WsMessage;
}

function macOver(seq: number, payload: WsMessage, secret: string): string {
  const canonical = JSON.stringify({ seq, payload });
  return createHmac("sha256", secret).update(canonical).digest("hex");
}

export function signEnvelope(input: { seq: number; payload: WsMessage }, secret: string): Envelope {
  return {
    seq: input.seq,
    payload: input.payload,
    sig: macOver(input.seq, input.payload, secret),
  };
}

export function verifyEnvelope(env: Envelope, secret: string): { seq: number; payload: WsMessage } | null {
  if (typeof env?.sig !== "string" || env.sig.length === 0) return null;
  // HMAC must be computed over the AS-RECEIVED payload object (preserves the
  // client's key insertion order). Computing it over the zod-parsed object
  // would diverge whenever optional fields cause zod to reorder keys per the
  // schema definition vs the client's construction order — producing a
  // bad-signature kick even though both sides have the same data. Validate
  // with zod AFTER the HMAC check, purely for type safety.
  const expected = macOver(env.seq, env.payload, secret);
  if (expected.length !== env.sig.length) return null;
  try {
    if (!timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(env.sig, "hex"))) return null;
  } catch {
    return null;
  }
  const parsed = parseMessage(env.payload);
  if (!parsed.success) return null;
  return { seq: env.seq, payload: parsed.data };
}
