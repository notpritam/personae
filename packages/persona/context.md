<!-- packages/persona/context.md -->
<!-- Feature folder context for the Persona Studio package. -->

# @personae/persona — Persona Studio

> CRUD on `persona.md` / `voice.md` / `flux.md` / `identity.json` files. Schema validation. Templates.

## Purpose

Owns avatar authoring on disk. Reads and writes the four canonical avatar files atomically. Validates schemas. Provides default starter content.

## Public API

- `createAvatar(input)` — write fresh avatar to disk
- `readAvatar(avatarId)` — load all four files into a typed bundle
- `updateAvatar(avatarId, patch)` — partial update with validation
- `listAvatars()` — directory scan
- `validatePersona(input)` — zod-based validation, returns errors
- Events CRUD: `addEvent`, `listEvents`, `updateEvent`, `deleteEvent` — life-event timeline on events.jsonl
- Memory CRUD: `addMemoryEntry`, `listMemory`, `updateMemoryEntry`, `deleteMemoryEntry` — character self-knowledge on memory.jsonl + rendered memory.md
- Assets CRUD: `addAsset`, `listAssets`, `deleteAsset`, `getAssetBytes` — image library (files in assets/, metadata in index.jsonl)
- State CRUD: `readState`, `updateState` — daily state on state.json
- `renderPersonaMd(avatarId)` — re-renders persona.md AUTO block from flagged events + memory entries

## Internal flows

- Atomic write: temp file → fsync → rename (POSIX atomic on same FS)
- YAML frontmatter parse for voice.md and flux.md
- Markdown body parse for persona.md
- JSON for identity.json
- events.jsonl + memory.jsonl + assets/index.jsonl + state.json all use atomic-rename writes via atomicWrite
- persona.md AUTO/OPERATOR two-section pattern; AUTO regenerated from flagged entries on every events/memory mutation

## Dependencies

- **Imports:** `@personae/types`, `yaml`, `zod`, `node:fs/promises`
- **Used by:** `apps/server` (avatar CRUD endpoints), `apps/cli` (Phase 2+)

## Relations

This is the only writer of persona/voice/flux/identity files. Other subsystems READ via this API; never write directly.

## Tests

- `tests/atomic-write.test.ts` — atomicity guarantees
- `tests/validate.test.ts` — schema validation for persona/voice/flux
- `tests/repo.test.ts` — full CRUD lifecycle
- `tests/events.test.ts` — life-event timeline CRUD
- `tests/character-memory.test.ts` — memory entry CRUD + memory.md render
- `tests/assets.test.ts` — image library CRUD
- `tests/state.test.ts` — daily state CRUD
- `tests/render-persona.test.ts` — persona.md AUTO block rendering
- `tests/render-on-mutation.test.ts` — AUTO block re-render on events/memory mutation
