<!-- extension/context.md -->
<!-- Chrome MV3 extension that bridges Meta Business Suite messages to the local personae server. -->

# @personae/extension

> Chrome MV3 extension. Reads DMs out of Meta Business Suite's web UI and pipes them to the local personae server via WebSocket; receives reply text back and simulates the operator typing + sending.

## Purpose

This is the only piece of personae that runs in the operator's browser. It runs against business.facebook.com/latest/inbox/\* and is authorized by the operator's already-logged-in Meta session. No API keys, no app review.

## Public API

N/A — extension is a deployment artifact, not a library. Loaded "unpacked" into Chrome for v1.

## Internal flows

- Service worker (`src/background/`) owns the WS client. Reconnect with exponential backoff.
- Content script (`src/content/business-suite.ts`) observes the DOM for inbound messages (Task 6) and injects outbound replies (Task 8).
- Popup (`src/popup/`) is the pairing UI.
- Shared HMAC envelope + secret types come from `@personae/extension-bridge`.

## Contents

- `manifest.json` — MV3 manifest
- `vite.config.ts` — build config via @crxjs
- `src/` — TypeScript sources
- `tests/` — vitest under jsdom
- `icons/` — extension icons
