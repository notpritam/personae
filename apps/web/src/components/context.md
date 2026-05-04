<!-- apps/web/src/components/context.md -->
<!-- Reusable UI building blocks. Used across multiple routes. -->

# components

## Contents

- `avatar-card.tsx` — clickable card showing one avatar
- `chat-panel.tsx` — interactive Claude chat panel used in the avatar wizard's Backstory step. Iterates on a structured backstory draft via `POST /generate/backstory-chat`; "Use this draft" applies the latest draft to wizard form fields.
- `tabs.tsx` — controlled tab nav primitive. `<Tabs items value onChange>` renders an underlined nav row.
