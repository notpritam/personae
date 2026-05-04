<!-- packages/types/src/context.md -->
<!-- TypeScript source root for @personae/types. -->

# src

The package's TypeScript source. Each file owns one concept group.

## Contents

- `index.ts` — public re-exports
- `ids.ts` — typed IDs (AvatarId, PersonId, etc.)
- `persona.ts` — Persona / Backstory / ForbiddenTopics types
- `voice.ts` — VoiceRules + VoiceRulesViolation types
- `flux.ts` — FluxConfig + FluxSetting types
- `events.ts` — Event (life-event timeline records)
- `memory.ts` — MemoryEntry + MemoryCategory (character self-knowledge)
- `assets.ts` — AssetMeta + AssetCategory (image library metadata)
- `state.ts` — AvatarState (daily mood/activity/location snapshot)
- `posts.ts` — PostDraft + PostStatus (post draft records)
- `facts.ts` — Fact (schema v2 with provenance) + FactCategory/Confidence/Status + FactDelta
- `identity.ts` — IdentityMapEntry + ContextBundle + PlatformState + PersonContextSnapshot
- `people.ts` — IdentitiesJson + MergeReport + AutoResolveLevel
