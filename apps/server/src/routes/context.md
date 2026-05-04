<!-- apps/server/src/routes/context.md -->
<!-- Hono route modules — one file per top-level path. -->

# routes

Each file mounts a sub-app for one top-level path.

## Contents

- `health.ts` — GET /health
- `config.ts` — GET/PUT /config
- `avatars.ts` — GET/POST/PATCH /avatars (added in Task 15)
- `generate.ts` — POST /generate/backstory — shells out to local `claude` CLI for AI-assisted backstory drafting in the wizard (Phase 1 stop-gap; full Generation layer arrives in Phase 2)
