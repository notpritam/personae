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

## Internal flows

- Atomic write: temp file → fsync → rename (POSIX atomic on same FS)
- YAML frontmatter parse for voice.md and flux.md
- Markdown body parse for persona.md
- JSON for identity.json

## Dependencies

- **Imports:** `@personae/types`, `yaml`, `zod`, `node:fs/promises`
- **Used by:** `apps/server` (avatar CRUD endpoints), `apps/cli` (Phase 2+)

## Relations

This is the only writer of persona/voice/flux/identity files. Other subsystems READ via this API; never write directly.

## Tests

- `tests/atomic-write.test.ts` — atomicity guarantees
- `tests/validate.test.ts` — schema validation for persona/voice/flux
- `tests/repo.test.ts` — full CRUD lifecycle
