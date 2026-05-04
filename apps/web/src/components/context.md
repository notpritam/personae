<!-- apps/web/src/components/context.md -->
<!-- Reusable UI building blocks. Used across multiple routes. -->

# components

## Contents

- `avatar-card.tsx` — clickable card showing one avatar
- `chat-panel.tsx` — interactive Claude chat panel used in the avatar wizard's Backstory step. Iterates on a structured backstory draft via `POST /generate/backstory-chat`; "Use this draft" applies the latest draft to wizard form fields.
- `tabs.tsx` — controlled tab nav primitive. `<Tabs items value onChange>` renders an underlined nav row.
- `timeline-section.tsx` — self-contained CRUD list of life events for one avatar. Fetches via `api.listEvents` on mount; inline add/edit forms; refetches after every mutation.
- `memory-section.tsx` — self-contained CRUD list of character-memory entries grouped by canonical category (8 categories, collapsible). Fetches via `api.listMemory`; inline add/edit forms with category select; refetches after every mutation.
- `image-library.tsx` — self-contained image-asset grid + multipart uploader. Fetches via `api.listAssets`; thumbnails via `api.assetBytesUrl`; enforces 5 MB cap with inline error.
