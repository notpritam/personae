<!-- apps/server/src/routes/context.md -->
<!-- Hono route modules — one file per top-level path. -->

# routes

Each file mounts a sub-app for one top-level path.

## Contents

- `health.ts` — GET /health
- `config.ts` — GET/PUT /config
- `avatars.ts` — GET/POST/PATCH /avatars (added in Task 15)
- `generate.ts` — POST /generate/backstory (single-shot) and POST /generate/backstory-chat (multi-turn) — shells out to local `claude` CLI for AI-assisted backstory drafting in the wizard (Phase 1 stop-gap; full Generation layer arrives in Phase 2). The chat endpoint is stateless: frontend sends full message history each turn.
- `events.ts` — GET/POST/PATCH/DELETE /avatars/:name/events (Phase 2). Avatar timeline; delegates to `@personae/persona`'s `events` module. Reads avatar name from `c.var.avatarName` set by parent middleware in `index.ts`.
- `memory.ts` — GET/POST/PATCH/DELETE /avatars/:name/memory (Phase 2). Operator-authored character self-knowledge; categories: personality/preferences/relationships/backstory_beats/skills/fears/goals/other.
- `state.ts` — GET/PUT /avatars/:name/state (Phase 2). Single-document daily-state (mood/activity/location).
- `assets.ts` — GET/POST/DELETE /avatars/:name/assets and GET /avatars/:name/assets/:id/bytes (Phase 2). Image library — multipart upload (field `file`, field `category`, optional `description`); 5MB cap; mime allowlist image/jpeg|png|webp.
- `posts.ts` — GET/POST/PATCH/DELETE /avatars/:name/posts (per-avatar) and GET /posts?status= (cross-avatar) (Phase 2). Post drafts; SQLite-backed via Drizzle (no persona-package wrapper).
