<!-- apps/web/src/routes/context.md -->
<!-- React route components — one file per top-level path. -->

# routes

Each file is a top-level page rendered by the router in `App.tsx`. Authenticated routes render inside `AppShell` and pull selected-persona state via `useAppShell()`.

## Contents

- `onboarding.tsx` — welcome / API keys / preferences (3-screen wizard); also the destination for the extension "Pair extension" flow.
- `avatar-wizard.tsx` — 5-step avatar creation wizard (identity → backstory → voice → face → schedule → review). Phase 1 only persists identity + backstory; voice/face/schedule are placeholder steps.
- `home.tsx` — Life dashboard. Top row: `LifeStateHero` + `IdentityCard`. Middle row: `FamilyPreview`, `TimelinePreview`, `MemoryHighlights`, `TodoSection`. Bottom row: `QuickActionsRow` + `RecentActivityFeed`.
- `timeline.tsx` — Top-level Timeline page. Thin wrapper around `TimelineSection` for the selected avatar — life events as a chronological record.
- `memory.tsx` — Top-level Memory page. Thin wrapper around `MemorySection` for the selected avatar — character self-knowledge across 8 canonical categories.
- `family.tsx` — Top-level Family page. Category-pinned (`relationships`) view of `MemoryEntry` rows rendered as a card grid; inline add / edit / delete form posts to the memory API with `category: "relationships"` locked.
- `inbox.tsx` — Unified, platform-badged DM inbox. Left rail = `PlatformFilter` chips + merged thread list across every live connector; right pane is a Phase 8 placeholder.
- `approvals.tsx` — HIL approvals queue. Lists pending DM replies and scheduled posts via `ApprovalCard`; 404 from the stub endpoint surfaces an amber banner.
- `content.tsx` — Cross-platform Content surface with `?tab=` deep-linking (posts / images / files) and a visual `PlatformFilter` row. Memory and Timeline used to live here as tabs; Phase 7.5 promoted them to top-level routes.
- `connections.tsx` — Grid of per-platform `ConnectionCard` tiles for the active persona; Meta platforms expose a "Pair extension" CTA that deep-links to `/onboarding`.
- `settings.tsx` — Browser-extension pairing status + read-only `PersonaeConfig` dump.
