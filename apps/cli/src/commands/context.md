<!-- apps/cli/src/commands/context.md -->
<!-- Personae CLI command handlers. -->

# commands

Individual CLI command handlers. Each exports a function the commander router invokes.

## Contents

- `extension-pair.ts` — print/rotate extension shared secret
- `extension-status.ts` — query server for extension connection state
- `reply.ts` — POST an outbound DM reply via `POST /avatars/:name/dm/:platform/send`
