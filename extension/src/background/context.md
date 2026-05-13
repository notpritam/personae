<!-- extension/src/background/context.md -->
<!-- Service-worker entry + WebSocket client for the extension. -->

# background

Service-worker entry and supporting modules.

## Contents

- `index.ts` — service-worker entry, routes messages between popup/content and the WS client
- `ws-client.ts` — auto-reconnecting WebSocket client
- `inbox-tab.ts` — supervises a pinned Business Suite monitor tab; reopens on close and bounces URL drift
- `worker-tabs.ts` — transient per-thread worker tabs spawned in response to new_activity events (Phase 6)
