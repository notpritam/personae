// packages/extension-bridge/tests/auth.test.ts
// HMAC envelope sign + verify round-trip and tamper detection.

import { describe, it, expect } from "vitest";
import { signEnvelope, verifyEnvelope } from "../src/auth.js";
import { generateSecret } from "../src/secret.js";

describe("signEnvelope / verifyEnvelope", () => {
  const secret = generateSecret();
  const payload = { type: "ping" } as const;

  it("round-trips a valid envelope", () => {
    const env = signEnvelope({ seq: 1, payload }, secret);
    const out = verifyEnvelope(env, secret);
    expect(out).toEqual({ seq: 1, payload });
  });

  it("rejects a tampered payload", () => {
    const env = signEnvelope({ seq: 1, payload }, secret);
    env.payload = { type: "pong" };
    expect(verifyEnvelope(env, secret)).toBeNull();
  });

  it("rejects a tampered seq", () => {
    const env = signEnvelope({ seq: 1, payload }, secret);
    env.seq = 2;
    expect(verifyEnvelope(env, secret)).toBeNull();
  });

  it("rejects wrong secret", () => {
    const env = signEnvelope({ seq: 1, payload }, secret);
    expect(verifyEnvelope(env, generateSecret())).toBeNull();
  });

  it("rejects envelopes with missing sig", () => {
    expect(verifyEnvelope({ seq: 1, payload, sig: "" } as never, secret)).toBeNull();
  });

  it("rejects envelopes whose payload fails schema validation", () => {
    // Forge a signature on a structurally-invalid payload by computing it manually,
    // then check that verify still rejects it because the payload doesn't pass parseMessage.
    // We can simulate this by signing with the right secret but passing a clearly invalid payload.
    // Easiest: take a valid envelope and mutate the payload to one parseMessage will reject,
    // without updating the sig — that will fail at sig check first, which still returns null.
    // To specifically exercise the schema-validation branch, we sign a bogus payload manually:
    const crypto = require("node:crypto");
    const seq = 1;
    const badPayload = { type: "definitely-not-a-message" };
    const canonical = JSON.stringify({ seq, payload: badPayload });
    const sig = crypto.createHmac("sha256", secret).update(canonical).digest("hex");
    expect(verifyEnvelope({ seq, payload: badPayload as never, sig }, secret)).toBeNull();
  });

  it("rejects envelopes with a non-hex sig of correct length (triggers timingSafeEqual catch)", () => {
    // A 64-char string that is NOT valid hex (contains 'g'-'z') will make Buffer.from(..., "hex")
    // silently return a zero-length buffer (Node.js behaviour), causing timingSafeEqual to throw
    // because the buffer lengths differ from the expected 32-byte buffer.
    const nonHexSig = "g".repeat(64); // 64 chars, none are valid hex
    expect(verifyEnvelope({ seq: 1, payload, sig: nonHexSig } as never, secret)).toBeNull();
  });
});

describe("generateSecret", () => {
  it("returns a 64-char hex string", () => {
    const s = generateSecret();
    expect(s).toMatch(/^[0-9a-f]{64}$/);
  });

  it("returns different values each call", () => {
    expect(generateSecret()).not.toEqual(generateSecret());
  });
});
