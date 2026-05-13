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
  const parsed = parseMessage(env.payload);
  if (!parsed.success) return null;
  const expected = macOver(env.seq, parsed.data, secret);
  if (expected.length !== env.sig.length) return null;
  try {
    if (!timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(env.sig, "hex"))) return null;
  } catch {
    return null;
  }
  return { seq: env.seq, payload: parsed.data };
}
