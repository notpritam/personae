<!-- apps/web/src/routes/context.md -->
<!-- React route components — one file per top-level path. -->

# routes

Each file is a top-level page rendered by the router in `App.tsx`.

## Contents

- `onboarding.tsx` — welcome / API keys / preferences (3-screen wizard)
- `dashboard.tsx` — empty state + avatar list (added in Task 18)
- `avatar-wizard.tsx` — 5-step avatar creation wizard (identity → backstory → voice → face → schedule → review). Phase 1 only persists identity + backstory; voice/face/schedule are placeholder steps.
- `avatar-detail.tsx` — read/edit one avatar (added in Task 20)
