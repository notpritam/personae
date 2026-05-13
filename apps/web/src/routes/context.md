<!-- apps/web/src/routes/context.md -->
<!-- React route components — one file per top-level path. -->

# routes

Each file is a top-level page rendered by the router in `App.tsx`. Authenticated routes render inside `AppShell` and pull selected-persona state via `useAppShell()`.

## Contents

- `onboarding.tsx` — welcome / API keys / preferences (3-screen wizard); also the destination for the extension "Pair extension" flow.
- `avatar-wizard.tsx` — 5-step avatar creation wizard (identity → backstory → voice → face → schedule → review). Phase 1 only persists identity + backstory; voice/face/schedule are placeholder steps.
- `home.tsx` — Persona-centric Home: composes `HomeHeaderCard`, `QuickActionsRow`, `TodoSection`, and `RecentActivityFeed` for the selected avatar.
- `inbox.tsx` — Unified, platform-badged DM inbox. Left rail = `PlatformFilter` chips + merged thread list across every live connector; right pane is a Phase 8 placeholder.
- `approvals.tsx` — HIL approvals queue. Lists pending DM replies and scheduled posts via `ApprovalCard`; 404 from the stub endpoint surfaces an amber banner.
- `content.tsx` — Cross-platform Content surface with `?tab=` deep-linking (posts / images / files / memory / timeline) and a visual `PlatformFilter` row.
- `connections.tsx` — Grid of per-platform `ConnectionCard` tiles for the active persona; Meta platforms expose a "Pair extension" CTA that deep-links to `/onboarding`.
- `settings.tsx` — Browser-extension pairing status + read-only `PersonaeConfig` dump.
