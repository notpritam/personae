<!-- extension/src/background/services/context.md -->
<!-- Background-script services. Each file is one concern; index.ts wires them. -->

# Background services

- `tab-supervisor.ts` — opens the two pinned-free BS tabs (`/latest/home` + `/latest/inbox/all`) once per session after the WS confirms connected. Does NOT auto-reopen if the user manually closes either.
- `worker-tabs.ts` — spawns/tracks one worker tab per inbox sender, capped at MAX_WORKER_TABS with LRU eviction. Records each tab's lastActivityAt; the idle alarm closes any worker tab whose lastActivityAt is older than IDLE_CLOSE_MS.
- `tab-validator.ts` — periodic alarm pings each worker tab's content script via `verify_open_thread` and closes any whose open participant_name doesn't match the claim, so the next inbox_list_snapshot can respawn cleanly.
