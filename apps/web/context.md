<!-- apps/web/context.md -->
<!-- Feature folder context for the React 19 + Vite frontend. -->

# @personae/web — Frontend

> React 19 + Vite SPA. Talks to the Hono backend over HTTP (vite dev proxies /api → localhost:7878).

## Purpose

Single-operator UI. Walks through onboarding (collect API keys), creates avatars via a 5-step wizard, lists avatars on a dashboard, edits any avatar's persona/voice/flux files.

## Public API

None — this is a deployable app, not a library. Routes:

- `/onboarding` — initial setup wizard (added in Task 17)
- `/` — dashboard (added in Task 18)
- `/avatars/new` — avatar creation wizard (added in Task 19)
- `/avatars/:name` — avatar detail/edit (added in Task 20)

## Internal flows

- App boot: fetch `/config` → if `api_keys` are null, redirect to `/onboarding`
- Wizard submission: POST `/avatars` → on success redirect to dashboard
- Detail edit: PATCH `/avatars/:name` with the changed slice

## Dependencies

- **Imports:** `@personae/types`, `react`, `react-router-dom`, `class-variance-authority`, `tailwindcss`
- **Used by:** the operator's browser

## Relations

The frontend has no persistent state of its own — all state lives behind the backend API.

## Tests

None in Phase 1. Manual smoke tests at the end of each frontend task.
