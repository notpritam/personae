<!-- extension/src/background/services/context.md -->
<!-- Background-script services. Each file is one concern; index.ts wires them. -->

# Background services

- `tab-validator.ts` — periodic alarm pings each worker tab's content script via `verify_open_thread` and closes any whose open participant_name doesn't match the claim, so the next inbox_list_snapshot can respawn cleanly.
