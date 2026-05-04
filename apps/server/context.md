<!-- apps/server/context.md -->
<!-- Feature folder context for the Hono backend. -->

# @personae/server — Hono backend

> Local HTTP API on localhost:7878. Owns SQLite + Drizzle init, REST endpoints for avatars/config/health.

## Purpose

Single Node process that serves the React frontend's data needs and exposes the persona authoring API. v1 has no Claude/EL/Replicate calls — those land in Phase 2.

## Public API (HTTP)

- `GET /health` — liveness check
- `GET /config` — read `~/.personae/config.json`
- `PUT /config` — write `~/.personae/config.json`
- `GET /avatars` — list avatars
- `POST /avatars` — create avatar
- `GET /avatars/:name` — read full bundle
- `PATCH /avatars/:name` — update fields

## Internal flows

- Startup: `initDb()` opens `~/.personae/db.sqlite` (WAL mode) and runs schema DDL.
- Each request validated via zod, delegated to `@personae/persona` for disk operations.

## Dependencies

- **Imports:** `@personae/persona`, `@personae/types`, `hono`, `@hono/node-server`, `drizzle-orm`, `better-sqlite3`, `zod`
- **Used by:** `apps/web` (via fetch over HTTP), `apps/cli` (Phase 2+)

## Relations

This is the only writer of `~/.personae/db.sqlite`. Other subsystems (Memory, Generation when they land) own their own tables but go through this DB connection.

## Tests

- `tests/routes-avatars.test.ts` — integration tests against the avatar routes
