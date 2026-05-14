<!-- extension/src/background/dispatch/context.md -->
<!-- Per-message-kind business logic for inbound WS messages handled by the SW. -->

# dispatch

Per-message-kind business logic for inbound WS messages. The SW orchestrator
in `../index.ts` wires the WS client and forwards each incoming message to
the matching dispatcher here. Dispatch modules are leaf-ish — they call into
the service singletons (`../services/*`) but never own boot state.

## Contents

- `refresh.ts` — `refresh_request` routing across monitor / worker /
  comments-monitor tabs.
- `outbound.ts` — `outbound_reply` and `outbound_comment_reply` dispatch
  to content scripts, plus `send_result` reporting back to the server.
