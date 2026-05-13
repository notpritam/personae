<!-- packages/extension-bridge/context.md -->
<!-- Wire protocol + auth helpers shared between the local server and the browser extension. -->

# @personae/extension-bridge

> Wire protocol + auth helpers shared between the local server and the browser extension.

## Purpose

Defines the WebSocket message schema (zod-validated, discriminated union), HMAC auth (sign/verify), and shared-secret persistence helpers. No runtime side effects; pure types + functions. Imported by both `apps/server` and `extension/`.

## Public API

- `WsMessage` (union) + `parseMessage(unknown)` → typed
- `signEnvelope({seq, payload}, secret)` → `Envelope` (the wire format)
- `verifyEnvelope(envelope, secret)` → typed payload or `null`
- `generateSecret()` → 64-char hex string

## Internal flows

HMAC-SHA256 over `JSON.stringify({seq, payload})` keyed by the shared secret. Constant-time compare on verify.

## Contents

- `src/messages.ts` — message schemas + parser (added in Task 2)
- `src/auth.ts` — sign/verify (added in Task 3)
- `src/secret.ts` — generation (added in Task 3)
