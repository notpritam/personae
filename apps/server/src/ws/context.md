<!-- apps/server/src/ws/context.md -->
<!-- WebSocket-side server modules: extension bridge + outbound queue. -->

# ws

WebSocket handlers and supporting state for talking to the browser extension.

## Contents

- `extension-bridge.ts` — connection handler, auth, message routing
- `outbound-queue.ts` — per-avatar FIFO of pending outbound replies
