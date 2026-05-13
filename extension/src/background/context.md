<!-- extension/src/background/context.md -->
<!-- Service-worker entry + WebSocket client for the extension. -->

# background

Service-worker entry and supporting modules.

## Contents

- `index.ts` — service-worker entry, routes messages between popup/content and the WS client
- `ws-client.ts` — auto-reconnecting WebSocket client
- `services/` — per-concern background services (tab supervisor, worker tabs, tab validator). See `services/context.md`.
