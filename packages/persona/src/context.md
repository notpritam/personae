<!-- packages/persona/src/context.md -->
<!-- TypeScript source root for @personae/persona. -->

# src

## Contents

- `index.ts` — public re-exports
- `repo.ts` — CRUD on the four avatar files
- `validate.ts` — zod schemas + parse helpers
- `templates.ts` — default starter content for new avatars
- `workspace.ts` — `~/.personae/` path resolution
- `atomic-write.ts` — temp + rename helper used by every disk write
- `events.ts` — life-event timeline CRUD on events.jsonl
- `character-memory.ts` — character self-knowledge CRUD on memory.jsonl + rendered memory.md
- `assets.ts` — image library CRUD (files in assets/, metadata in index.jsonl)
- `state.ts` — daily state CRUD on state.json
- `render-persona.ts` — re-renders persona.md AUTO block from flagged events + memory entries
- `ids.ts` — shared ULID-style id generator (`newPrefixedId`)
- `identity.ts` — identity layer mapping (platform, handle) → person_id (JSONL canonical, SQLite cache)
