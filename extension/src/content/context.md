<!-- extension/src/content/context.md -->
<!-- Content scripts injected into Meta Business Suite tabs. -->

# content

Content scripts that run inside the Business Suite browser tab.

## Contents

- `business-suite.ts` — DOM observer (Task 6) and outbound injector (Task 8); stub for now
- `thread-list-observer.ts` — reactive observer over the left thread rail; emits new_activity events on row/snippet changes (Phase 6 worker-tab flow)
