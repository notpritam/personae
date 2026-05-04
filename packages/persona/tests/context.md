<!-- packages/persona/tests/context.md -->
<!-- Tests for @personae/persona — sibling layout per CONVENTIONS Rule 4. -->

# tests

## Contents

- `atomic-write.test.ts` — temp + rename atomicity
- `validate.test.ts` — schema validation (added in Task 10)
- `repo.test.ts` — full CRUD lifecycle (added in Task 12)
- `events.test.ts` — life-event timeline CRUD on events.jsonl
- `character-memory.test.ts` — memory entry CRUD + memory.md render
- `assets.test.ts` — image library CRUD (files in assets/, metadata in index.jsonl)
- `state.test.ts` — daily state CRUD on state.json
- `render-persona.test.ts` — persona.md AUTO block rendering from flagged entries
- `render-on-mutation.test.ts` — AUTO block re-render on every events/memory mutation
