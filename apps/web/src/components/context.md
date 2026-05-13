<!-- apps/web/src/components/context.md -->
<!-- Reusable UI building blocks. Used across multiple routes. -->

# components

## Contents

- `app-shell.tsx` — Authenticated layout shell. Loads the avatar list once, owns global selected-persona state, renders the `Sidebar` plus the routed `<Outlet />`. Child routes consume context via `useAppShell()`.
- `sidebar.tsx` — Fixed-width left rail with `PersonaSwitcher`, live nav grouped by section (Life / Output / Comms / Platforms), disabled stubs, and a pinned Settings link. Polls the per-avatar approvals queue for the badge count.
- `persona-switcher.tsx` — Avatar dropdown anchored in the sidebar header; "+ Create new persona" footer routes to the wizard.
- `sidebar-nav-item.tsx` — Single sidebar row: `NavLink` with active styling, optional trailing badge, or disabled "Coming soon" tooltip variant.
- `coming-soon.tsx` — Generic placeholder for routes whose feature ships in a later phase (Notifications, Insights, etc.).
- `platform-badge.tsx` — Tiny color-coded pill for one social platform, used in lists / filters.
- `platform-filter.tsx` — Multi-select platform toggle row built on `PlatformBadge`.
- `connection-card.tsx` — Single platform tile on the Connections page; shows connector state and a Meta-only "Pair extension" CTA.
- `life-state-hero.tsx` — Primary "Right now" card on the Life dashboard. Wraps `<StatePanel>` with header / subtitle and the dashboard card chrome.
- `identity-card.tsx` — Identity card on the Life dashboard. Avatar bubble, @name, tagline, connector-summary chip, and a definition list of timezone / locale / created / updated. Replaces the retired `home-header-card.tsx`.
- `family-preview.tsx` — Compact "Family & relationships" preview on Home. Shows up to four `MemoryEntry` rows where `category === "relationships"`; "View all →" jumps to `/family`.
- `timeline-preview.tsx` — Compact "Recent timeline" preview on Home. Top 5 events sorted by `date` desc; "View all →" jumps to `/timeline`.
- `memory-highlights.tsx` — Compact "Memory highlights" preview on Home. Top 5 non-relationship `MemoryEntry` rows sorted by `updated_at` desc; "View all →" jumps to `/memory`.
- `quick-actions-row.tsx` — Row of four primary actions on Home; only "Create Post" is live for Phase 7, the rest are disabled with a tooltip.
- `todo-section.tsx` — Cross-platform to-do list for Home: pending approvals + unread DM counts per live connector.
- `recent-activity-feed.tsx` — Cross-platform Home feed: merges DM threads from every live connector, sorts by last activity, renders the top 5 rows.
- `approval-card.tsx` — Single HIL approval row. Shows the AI-proposed reply or scheduled post, allows inline edits, POSTs the decision and calls `onResolved` on success.
- `chat-panel.tsx` — Interactive Claude chat panel used in the avatar wizard's Backstory step. Iterates on a structured backstory draft via `POST /generate/backstory-chat`; "Use this draft" applies the latest draft to wizard form fields.
- `timeline-section.tsx` — Self-contained CRUD list of life events for one avatar. Fetches via `api.listEvents` on mount; inline add/edit forms; refetches after every mutation.
- `memory-section.tsx` — Self-contained CRUD list of character-memory entries grouped by canonical category (8 categories, collapsible). Fetches via `api.listMemory`; inline add/edit forms with category select; refetches after every mutation.
- `image-library.tsx` — Self-contained image-asset grid + multipart uploader. Fetches via `api.listAssets`; thumbnails via `api.assetBytesUrl`; enforces 5 MB cap with inline error.
- `state-panel.tsx` — Self-contained editor for an avatar's daily state (mood / activity / location). Fetches via `api.getState`; sends only changed fields to `api.updateState` (empty string clears via `null`); optional checkbox appends a "State change:" event to the timeline after a successful save.
- `post-composer.tsx` — Self-contained list + editor for an avatar's post drafts. Fetches `api.listPosts` and `api.listAssets` on mount; new-draft form picks an image from the asset library; inline edit/delete on each existing draft; status radio limited to `draft`/`queued`.
