<!-- docs/plans/MASTER_PLAN.md -->
<!-- Living reference for the 7-phase build sequence + cross-cutting features. -->

---

title: Personae — Master Plan
date: 2026-05-03
status: Active (canonical phasing reference)
audience: operator, subagents, future contributors

---

# Personae — Master Plan

A living reference for _what we're building, in what order, and why_. Read this once before picking up any sub-spec or implementation plan. Updated as scope shifts.

## Vision (one paragraph)

Personae is a free, open-source, locally-installable tool that lets one operator author AI personas — personality, memory, voice, face — and run them autonomously on social platforms with mandatory AI disclosure. It runs entirely on the operator's own machine. v1 ships as a persona authoring environment with a built-in test loop (CLI in early phases, Playground later). v2+ adds real-platform connectors (Instagram, Telegram, X, Gmail) driven by Claude computer-use. The system is designed against a hard set of redlines that distinguish it from manipulation playbooks (no money tracking, no vulnerability mapping, mandatory disclosure, operator-confirmed identity merges, never deflect "are you AI").

## The 7 phases

The build is sequenced by user-visible value. Each phase ends with a runnable, demonstrable artifact. Within a phase, work is parallelizable across subagents. Cross-phase, work is sequential because each phase depends on the previous.

```
Phase 1    Avatar Creation                       ✅ done, merged 2026-05-04
Phase 2    Character Life Management             ← next
Phase 3    Memory & Identity (per-user)
Phase 4    Orchestrator + HIL + Trainer
Phase 5    Playground (test harness UI)
Phase 5.5  Generation Engine                     ← was old Phase 2, moved later
Phase 6    Real-Platform Connectors              ← was originally "v2"
Phase 7    Polish + Distribution
```

**Architectural principle (added 2026-05-04):** **Posting is decoupled from generation.** When the orchestrator (Phase 4) eventually posts content, it doesn't care where the content came from — manual upload + manual caption, AI-generated, or hybrid. Generation is one source; manual is another, equally valid. This is why Phase 2 (manual character authoring/management) ships before Phase 5.5 (the generation engine) — operators can run avatars manually as soon as Phase 6 ships, without depending on generation being ready.

---

## Phase 1 — Avatar Creation

**Goal:** Operator can install the tool, complete onboarding, and create an avatar end-to-end. Files land on disk where the operator can see and edit them. No generation, no memory layer, no orchestrator running. Just authoring.

**End-of-phase demo:**

1. `git clone <repo> && cd personae && ./install.sh`
2. `pnpm dev` starts backend at `localhost:7878`. Daemon registered.
3. Open browser. Onboarding wizard: verify Claude Code installed + authenticated. Collect ElevenLabs and Replicate API keys (with **Test** buttons). Save to `~/.personae/config.json` (encrypted via OS keychain).
4. Land on empty dashboard. Click "Create avatar."
5. 5-step wizard: identity → backstory (with template helper) → voice (form rules + ElevenLabs voice clone upload OR stock pick) → face (locked descriptors + LoRA-skip option) → schedule template.
6. Click "Save." Avatar "maya" appears on dashboard. Files exist on disk:
   - `~/.personae/avatars/maya/persona.md`
   - `~/.personae/avatars/maya/voice.md`
   - `~/.personae/avatars/maya/flux.md`
   - `~/.personae/avatars/maya/identity.json`
7. Operator opens the avatar's detail view; can edit any field; changes persist.

**What ships:**

- pnpm workspace skeleton (apps/web, apps/cli, packages/persona, packages/types, etc.)
- `apps/web` — React 19 + Vite frontend (skeleton, onboarding, wizard, dashboard)
- `apps/server` — Hono backend on `localhost:7878`
- `@personae/types` — shared TS types (AvatarId, PersonaInput, VoiceRules, FluxConfig, etc.)
- `@personae/persona` — CRUD on persona/voice/flux/identity files; schema validation; templates
- SQLite (`~/.personae/db.sqlite`) with initial schema (`avatars` table only — other tables added later phases)
- Install script: creates `~/.personae/`, registers launchd plist (mac) / systemd unit (linux) / Task Scheduler entry (win), starts backend
- Daemon registration + health endpoint + recovery on restart (just process restart in this phase; full recovery comes in Phase 4)
- README + LICENSE (MIT)
- Pre-commit pipeline (husky + lint-staged + oxlint + prettier + tsc + custom file/folder rules) per `docs/CONVENTIONS.md`
- CI on push (typecheck + tests) per `docs/TESTING.md`

**What does NOT ship in Phase 1:**

- Any Claude / ElevenLabs / Replicate generation calls. The wizard collects keys and tests them, but generation runs in Phase 2.
- Any Memory layer beyond the avatar files. No `people/`, no `identity_map.jsonl`, no `chat.jsonl` yet.
- The Orchestrator. No `scheduled_actions`, no tick loop, no HIL queue.
- The CLI test runner (Phase 2).
- The Playground (Phase 5).
- Any real platform connector (Phase 6).

**Subsystems involved:**

- Persona Studio (`@personae/persona`) — full
- Foundation (workspace, backend, frontend, install) — full
- Disclosure middleware (`@personae/disclosure`) — **stubbed** — bio prefix function exists but isn't applied (nothing to apply it to yet)

**Specs that govern Phase 1:**

- `docs/specs/2026-05-03-personae-parent-design.md` (parent — read once)
- `docs/CONVENTIONS.md` (rules + pre-commit + testing)
- `docs/TESTING.md` (5-layer testing)
- _Persona Studio sub-spec_ — to be written or rolled into Phase 1 plan

**Estimated build:** 1.5–2 weeks for one developer, or ~1 week with 3 subagents in parallel (foundation + persona + UI).

---

## Phase 2 — Character Life Management _(revised 2026-05-04)_

**Goal:** The avatar detail page becomes a rich character workspace, not a 3-tab markdown editor. Operator manages the avatar's life — events, authored memory, image library, daily state, and draft posts — through a tabbed UI. No generation engine in this phase; the orchestrator (Phase 4) will post whatever the operator queues, regardless of whether the content was uploaded or generated.

**End-of-phase demo:**

1. Operator opens an avatar's detail page. Tabbed interface:
   - **Overview** — name, tagline, current mood + activity + location with "last updated" timestamp
   - **Timeline** — chronological list of life events. Add ("Maya moved to Berlin, March 2024"), edit, delete. Each event has a date, title, description, optional location, optional image, optional mood-at-time. "Include in persona.md" toggle per event.
   - **Memory** — operator-authored character self-knowledge. Categorized entries (Personality, Preferences, Relationships, Backstory beats). Each entry: key + value + optional context. "Include in persona.md" toggle per entry.
   - **Images** — upload reference photos (drag-drop, multipart). Tag by category (face, full body, location, activity). Stored under `~/.personae/avatars/<name>/assets/` with `assets/index.jsonl` metadata. Delete from library.
   - **Posts** — manual draft queue. Pick image + write caption + save. No actual posting yet (Phase 6); drafts queue and persist.
   - **Files** — original 3-tab persona/voice/flux raw editor, kept for advanced use.
2. Toggling "include in persona.md" on any event/memory entry → `persona.md` re-renders with a `<!-- BEGIN AUTO -->...<!-- END AUTO -->` block containing flagged items. The `<!-- BEGIN OPERATOR -->` block stays untouched (same two-section pattern Memory subsystem uses).
3. State updates: operator changes "Maya's mood: anxious." `state.json` updates, last_updated bumps, optionally appends an event row ("State change: anxious") to the timeline.

**What ships:**

- Schema additions to `@personae/types`: `Event`, `MemoryEntry`, `AssetMeta`, `AvatarState`, `PostDraft`
- `@personae/persona` new modules (each with TDD):
  - `events.ts` — `events.jsonl` CRUD with atomic append via the existing queue
  - `character-memory.ts` — structured `memory.md` CRUD (named to disambiguate from Phase 3's per-user memory subsystem)
  - `assets.ts` — image library CRUD; multipart-uploaded files land under `assets/<id>.<ext>`; metadata in `assets/index.jsonl`
  - `state.ts` — `state.json` daily state CRUD
  - `render-persona.ts` — re-renders `persona.md`'s AUTO block from flagged events + memory entries
- New backend routes:
  - `GET/POST/PATCH/DELETE /avatars/:name/events`
  - `GET/POST/PATCH/DELETE /avatars/:name/memory`
  - `GET /avatars/:name/assets` · `POST /avatars/:name/assets` (multipart) · `DELETE /avatars/:name/assets/:assetId`
  - `GET/PUT /avatars/:name/state`
  - `GET/POST/PATCH/DELETE /avatars/:name/posts` · `GET /posts` (cross-avatar drafts list)
- New SQLite table `posts` (id, avatar_id, image_id, caption, status `draft|queued|posted|discarded`, created_at, scheduled_at?, posted_at?)
- Frontend: avatar detail page reworked with tab navigation; new components `TimelineSection`, `MemorySection`, `ImageLibrary`, `StatePanel`, `PostComposer`
- Schema migration for existing Phase-1 avatars: no events/memory/assets/state on disk yet → empty defaults on first read; no destructive changes
- All existing AI features from Phase 1 (chat panel, "Send notes" button, AI backstory generation) continue to work — no removals

**What does NOT ship in Phase 2:**

- Generation Layer (Claude/EL/Replicate at scale) — moved to Phase 5.5; Phase 1's AI backstory endpoint is the only Claude integration that exists
- CLI test runner (`personae chat`, `preview-post`, etc.) — moved to Phase 5.5
- Per-user memory / chat history / facts.md / identity_map — Phase 3 (this phase's "memory" is _authored character self-knowledge_, distinct concept)
- Scheduled actions / orchestrator / HIL queue — Phase 4
- Real-platform posting — Phase 6 (drafts queue only; nothing leaves the operator's machine)

**Subsystems involved:**

- Persona Studio (`@personae/persona`) — significantly extended; new modules listed above
- Foundation — frontend rework only, no backend infra changes beyond new routes

**Specs governing Phase 2:**

- This Master Plan section (canonical)
- Phase 2 implementation plan: `docs/plans/2026-05-04-phase-2-character-life-management.md`
- No separate sub-spec — scope is contained enough to plan inline

**Estimated build:** 2 weeks single-dev, ~1 week with 3 subagents in parallel (backend modules / frontend components / persona-md re-render).

---

## Phase 2.alt — Generation Engine _(was old Phase 2, see Phase 5.5)_

The original Phase 2 — full Generation Layer + CLI test runner — was moved to **Phase 5.5** during the 2026-05-04 plan revision. The architectural principle "posting is decoupled from generation" is what made the move possible: operators can author and run avatars manually through Phases 2–6 without the generation engine being ready, and Phase 5.5 builds it once we've learned from manual operation what generation actually needs to do.

The generation sub-spec at `docs/specs/2026-05-03-generation.md` remains the canonical design; just implemented later than originally planned.

**End-of-phase demo:**

1. After Phase 1: avatar "maya" exists on disk.
2. `personae chat maya` — opens an interactive REPL.
3. Type "hey." Maya replies in lowercase, no period, with her voice. Cost ~$0.01 per reply, displayed at the prompt.
4. Voice rules enforcer catches off-character output (regenerate once, escalate to operator if still wrong).
5. `personae preview-post maya kitchen_2am` — generates a Flux image using Maya's locked descriptors + kitchen_2am setting, plus a Claude-generated caption with `#AIgenerated` hashtag. Saves to `~/.personae/avatars/maya/assets/`. Opens it.
6. `personae preview-voice maya "heyy babe"` — generates an ElevenLabs voice note using Maya's voice clone. Saves and plays.

**What ships:**

- `@personae/generation` — full subsystem per `docs/specs/2026-05-03-generation.md`:
  - Claude Code adapter (`@anthropic-ai/claude-code`, no API key)
  - ElevenLabs adapter
  - Replicate / fal adapter
  - Recording adapter pattern (scenario-based fixtures)
  - `generateReply` with tool-use + structured output
  - `generateCaption`
  - `generateImage` (Flux + locked descriptors + per-setting seed ranges)
  - `generateVoiceNote` (ElevenLabs Instant Voice + TTS)
  - Voice rules enforcer (6 categories, deterministic regex/count)
  - Retry/backoff + per-adapter concurrency caps
  - Cost tracking (EL + Replicate only; Claude reports $0)
  - Catchphrase usage SQLite table
- `apps/cli` — `personae chat <avatar>`, `personae preview-post`, `personae preview-voice` commands
- Cost dashboard surface in the web app (separate from the existing avatar dashboard)
- Health-check expansions: verify Claude Code agent SDK works, verify EL clone capability, verify Replicate auth

**What does NOT ship in Phase 2:**

- Memory of conversations — chat.jsonl exists but is per-CLI-session, not per-user
- Identity layer (no `identity_map.jsonl`, no `people/`)
- Fact extraction's full pipeline (no `facts.md` writes yet)
- Orchestrator (no scheduled actions, no tick loop, no HIL queue)
- Playground (chat is CLI-only)

**Subsystems:**

- Generation (`@personae/generation`) — full
- Voice rules enforcer — full
- Persona Studio — small extension to expose `voice.md` rules to enforcer

**Spec:** `docs/specs/2026-05-03-generation.md`

**Estimated build:** 2 weeks for one dev, 1 week parallel (Claude adapter / EL adapter / Replicate adapter / voice rules / CLI).

---

## Phase 3 — Memory & Identity

**Goal:** Avatar remembers people across conversations. Multiple "users" the operator chats with as get their own folders. Cross-platform identity map exists (even if only one platform exercises it for now). Facts get extracted from messages. Validator confirms / contradicts them. Cold summarizer keeps likes/dislikes/timeline current. Operator can manually merge two persons.

**End-of-phase demo:**

1. After Phase 2: CLI REPL works.
2. Now in CLI: `personae chat maya --as user_447 "hey"`. Avatar replies. Run again with same `--as` — avatar continues the conversation, references prior context.
3. `personae chat maya --as user_447 "btw my wife is pregnant"`. After reply, check `~/.personae/avatars/maya/people/<id>/facts.md`. New fact appended with `[active]` status, `confidence: stated`, evidence quoted.
4. Run validator manually: `personae validate maya user_447`. Output: facts checked, confirmations counted.
5. Wait 24 hours (or `--force`): cold summarizer runs. `likes.md` + `dislikes.md` + `timeline.md` updated in AUTO blocks; OPERATOR blocks untouched.
6. `personae merge-persons maya prs_aaa prs_bbb` — interactive merge UI in CLI / web. Operator confirms. `_merged/` archive folder created. identity_map updated.

**What ships:**

- `@personae/memory` — full subsystem per `docs/specs/2026-05-03-memory-store.md`:
  - identity_map.jsonl + SQLite identity_index cache
  - Per-platform `chat.jsonl` + `state.json`
  - Per-person `facts.md` (schema v2 with provenance) + likes/dislikes/boundaries/timeline (two-section AUTO/OPERATOR)
  - Per-person `dont_do.md` + `do_more.md` + `trace_log.jsonl` + `validator_log.jsonl` (Trainer-fed; Trainer comes in Phase 4 but the files exist)
  - Per-avatar `lessons.md`
  - Extractor (called by Generation per reply — this is where the Phase 2 stub becomes real)
  - Validator (30min + on-msg + manual)
  - Cold summarizer (daily / 50-msg / manual)
  - Manual person-merge with auto-resolve toggle (Strict/Default/Aggressive)
  - Schema versioning + forward-only migrations
  - Recovery / repair (`verifyConsistency` on startup; `personae repair` CLI)
  - SQLite tables: `identity_index`, `fan_index`, `schema_migrations`, `catchphrase_usage`
  - Concurrency: per-avatar PQueue + advisory `flock` (queue + flock hybrid)
  - Atomic-rename pattern for full rewrites
- `apps/cli` extensions — `--as <handle>` flag, `merge-persons`, `validate`, `repair` commands
- Web dashboard extensions — per-avatar people list, person detail view (read-only initially)

**What does NOT ship in Phase 3:**

- Orchestrator (validator and summarizer run via CLI command in Phase 3; the periodic scheduling comes in Phase 4)
- Trainer (per-user signals don't accumulate yet; HIL doesn't exist)
- Playground UI (chat still CLI-only)

**Subsystems:**

- Memory (`@personae/memory`) — full
- Generation — extended to wire fact extraction into Memory's append path

**Spec:** `docs/specs/2026-05-03-memory-store.md`

**Estimated build:** 2.5–3 weeks for one dev, ~1.5 weeks parallel (identity / per-platform / per-person / extractor / validator / summarizer / merge / migrations).

---

## Phase 4 — Orchestrator + HIL + Trainer

**Goal:** Avatar runs autonomously on schedule. Operator approves drafts via HIL queue. System learns from operator's edits/rejections via Trainer. Validator and Summarizer now fire on schedule (not just on CLI demand). Advisor (Claude as fuzzy-decision helper) wakes at avatar's wake time.

**End-of-phase demo:**

1. After Phase 3: avatar has memory and identity.
2. Operator schedules a recurring action: `personae schedule maya validator_run "every 30min"`. Action enters `scheduled_actions` table.
3. Tick loop fires every 30s. Validator runs every 30min. Output written to `validator_log.jsonl`. Dashboard shows last run + outcomes.
4. Operator chats with Maya in CLI. Reply goes through HIL queue (default ON). Web dashboard shows pending draft. Operator clicks Approve / Edit / Reject (with reason).
5. After 5 rejections: `trainer_run` fires automatically. Reads signal logs, calls `distillLessons` via Generation, applies updates to per-user `dont_do.md` + per-avatar `lessons.md`.
6. Operator pauses the avatar via dashboard. Tick excludes paused avatars. Resume → next tick picks up.
7. Backend crashes mid-action. On restart, `recoverOnStartup()` resets orphaned claims, expires old HIL items, runs `verifyConsistency`. Dashboard shows recovery report.

**What ships:**

- `@personae/orchestrator` — full subsystem per `docs/specs/2026-05-03-orchestrator.md`:
  - Scheduler tick loop (30s, atomic claim via `UPDATE...RETURNING`)
  - Action dispatch table (8 v1 types)
  - `scheduled_actions` SQLite table
  - Recurrence DSL (`{kind: "every"|"daily_at"|"manual_only"}`)
  - HIL queue + lifecycle (queued → in_review → approved/edited/skipped/voice_rule_failed/expired)
  - Conflict HIL inbox (unified queue, filtered by kind)
  - Action-level retry (3 attempts at 2/10/30min)
  - Kill switches (per-avatar pause + global pause)
  - Advisor invocation with rate limits (3 v1 question kinds)
  - Trainer mechanics (signal aggregation + invocation)
  - Signal logs (`approved.jsonl`, `edits.jsonl`, `rejects.jsonl`)
  - Audit log (90-day retention)
  - `advisor_calls` and `trainer_runs` SQLite tables
  - Recovery on startup
  - Per-avatar serialization via PQueue
- `@personae/disclosure` — finally applied! Bio prefix + caption hashtag now mandatory in send pipeline (still v1-light: no C2PA, no watermark, no voice tone, no first-DM line)
- Web dashboard extensions — HIL approval inbox, kill switches, audit log viewer, advisor suggestions card

**What does NOT ship in Phase 4:**

- Playground UI (still CLI-driven)
- Real-platform connectors (no IG, no TG, no X, no Gmail yet)

**Subsystems:**

- Orchestrator (`@personae/orchestrator`) — full
- Disclosure (`@personae/disclosure`) — full (v1-scope: 5 lines)
- Generation extension — Advisor's `ask()` method, distillLessons + distillSummary fully wired
- Memory extension — Trainer's `applyTrainerLessons` write path

**Specs:** `docs/specs/2026-05-03-orchestrator.md`, `docs/specs/2026-05-03-personae-parent-design.md` (Disclosure section)

**Estimated build:** 3 weeks for one dev, ~1.5 weeks parallel (tick / claim / dispatch / HIL / advisor / trainer / kill switches / recovery / disclosure middleware).

---

## Phase 5 — Playground (test harness UI)

**Goal:** Operator can plug-and-play any persona against fake or real-imported user profiles. Three interaction modes (DM / Public Thread / Long-form Email). Sandbox state isolation with promote-flow. Time-jump simulation. Voice drift test. The thing originally pitched as "v1's primary surface" — now Phase 5.

**End-of-phase demo:**

1. After Phase 4: orchestrator is live; HIL works.
2. Operator navigates to Playground in web app. Picks avatar "maya," picks test user origin (hand-built form / from existing brain / paste-import from real IG bio).
3. Picks mode: DM. Three-column UI: controls / chat / live brain inspector.
4. Types as fake user "berlin_fan_447". Maya replies. Live inspector shows facts.md updates, audit log streaming.
5. Switches mode to Public Thread. Replies appear with multiple participants.
6. Switches mode to Email. Long-form reply with subject + body.
7. Clicks "End session." Promote-flow modal: checkboxes per fact/boundary, "promote selected" / "promote all" / "discard."
8. Voice drift test: 50 simulated messages, check voice consistency.
9. Time-jump: simulate "30 days later," verify state aged correctly.

**What ships:**

- `@personae/playground` — full subsystem (sub-spec to be written when this phase comes around):
  - Three test-user origins (hand-built / from existing brain / manual paste-import)
  - Three platform interaction modes (DM / Thread / Email)
  - Sandbox state isolation (read-real, write-sandbox, explicit promote)
  - End-of-session promote modal
  - Time-jump simulation
  - Voice drift test
  - Multi-user juggling
  - Reset state per session
- Web dashboard major addition — playground tab, three-column layout, live brain inspector, audit-log streaming via SSE

**What does NOT ship in Phase 5:**

- Real-platform connectors (Phase 6)
- Heavy disclosure (C2PA, watermark, voice tone, first-DM line) — Phase 6

**Subsystems:**

- Playground (`@personae/playground`) — full
- Orchestrator extension — playground actions added to dispatch table

**Spec:** to be written in Phase 5 (deferred from earlier brainstorm; diagrams 008 and 009 cover the design)

**Estimated build:** 2 weeks for one dev, ~1 week parallel (sources / modes / sandbox / promote-flow / inspector UI).

---

## Phase 5.5 — Generation Engine _(was the original Phase 2, moved here 2026-05-04)_

**Goal:** Build the full Generation Layer per `docs/specs/2026-05-03-generation.md`. By this point, we've manually authored and run avatars across Phases 1–5; we know what generation actually needs to do, what the right shape is, and whether the original sub-spec still fits without revision.

**Why this is late in the phasing now:**

- Generation is the highest-cost piece of the system: per-call API spend, prompt engineering, recording adapter setup, voice rules tuning, Claude Code SDK integration
- Operating manually first reveals which generation patterns matter and which don't (per the brainstorm's risk mitigation: don't build the engine before knowing what it should drive)
- The orchestrator (Phase 4) posts whatever's in the queue — operator-uploaded or AI-generated, equally valid. Generation is one source; manual is another.

**End-of-phase demo:**

1. After all prior phases: operator has been running avatars manually for some time.
2. `personae chat <avatar>` opens an interactive REPL. Avatar replies in-character. Voice rules enforced.
3. `personae preview-post <avatar> <setting>` generates a Flux image + Claude caption with `#AIgenerated` hashtag.
4. `personae preview-voice <avatar> "text"` generates an ElevenLabs voice note.
5. The "Generate with AI" entry points already in Phase 1 (backstory chat panel) get refactored to use the same Generation engine instead of the standalone `/generate/backstory*` endpoints; behavior unchanged from operator perspective.
6. New action types added to the orchestrator dispatch (Phase 4): generated drafts now flow through the same HIL queue as manual drafts. The post composer (Phase 2) gains a "Generate caption" button that fills the caption field.

**What ships:**

- `@personae/generation` — full subsystem per `docs/specs/2026-05-03-generation.md`:
  - Claude Code adapter (Agent SDK, no API key for Claude)
  - ElevenLabs adapter (voice clone + TTS)
  - Replicate / fal.ai adapter (Flux image gen)
  - Recording adapter pattern (scenario-based fixtures)
  - `generateReply` with tool-use + structured output
  - `generateCaption`, `generateImage`, `generateVoiceNote`
  - Voice rules enforcer (6 categories, deterministic regex/count)
  - Retry/backoff + per-adapter concurrency caps
  - Cost tracking (EL + Replicate; Claude reports $0)
  - Catchphrase usage SQLite table
- `apps/cli` — `personae chat`, `personae preview-post`, `personae preview-voice` commands (the Phase 1 stub gets fleshed out)
- Cost dashboard surface in the web app
- Health-check expansions: verify Claude Code SDK, EL clone capability, Replicate auth
- Refactor of Phase 1's `/generate/backstory*` endpoints to delegate to the new engine

**Subsystems:**

- Generation (`@personae/generation`) — full
- Voice rules enforcer — full
- Persona Studio — small extension to expose `voice.md` rules to enforcer

**Spec:** `docs/specs/2026-05-03-generation.md`

**Estimated build:** 2 weeks single-dev, 1 week parallel.

---

## Phase 6 — Real-Platform Connectors

**Goal:** Avatar runs on actual Instagram. Then Telegram, X, Gmail. Real users see real posts and DMs (with mandatory disclosure). Operator's risk surface starts here.

**End-of-phase demo:**

1. After Phase 5: avatar validated extensively in playground.
2. Operator clicks "Connect Instagram" in dashboard. Embedded Chromium opens. Operator logs in (handles 2FA). Cookies + storage captured to `avatars/maya/playwright-profile/` _or_ Claude computer-use grabs the session.
3. Bio auto-updates to `🤖 AI | <tagline>`. C2PA metadata added to images. Voice notes get 1-second identifier tone.
4. Schedule recurring action: "feed_post Mon/Wed/Fri 9am." Tick fires. Generation produces image + caption with `#AIgenerated` hashtag. Disclosure middleware applies. HIL queue holds the draft. Operator approves. Posts to IG.
5. Real user DMs Maya. Inbox poller picks it up. Identity resolution (new person → create record). Reply pipeline (same as playground). HIL queue. Operator approves. Reply lands.
6. After 50+ approved replies without issues, operator graduates avatar to `auto_send: true`. HIL gate now skipped per-avatar.
7. Repeat for Telegram, X, Gmail.

**What ships:**

- `@personae/platforms` — finally:
  - Decision deferred from parent spec amendment 1: Claude computer-use OR Playwright (depends on what's most reliable when Phase 6 arrives)
  - Per-platform handler (Instagram first, then TG / X / Gmail)
  - Per-avatar managed browser profile
  - Bio auto-prefix on first connect
  - Inbox polling with cookie/session refresh
  - Failure modes: account lock, rate limit, ToS warning → pause avatar + dashboard alert
- `@personae/disclosure` — heavy version:
  - C2PA metadata embedding for images
  - Image watermark (corner overlay)
  - Voice note identifier tone (1s)
  - First-DM disclosure line for new contacts
- Per-platform action types in Orchestrator dispatch (`feed_post`, `dm_reply`, `voice_note_send`, etc.)
- Auto-send graduation toggle per avatar

**What does NOT ship in Phase 6:**

- Cross-platform broadcast (post same content to multiple platforms simultaneously)
- Fuzzy-match identity merge (operator-confirmed only stays the rule)
- Persona drift detection (advisor v2)

**Subsystems:**

- Platforms (`@personae/platforms`) — full
- Disclosure — heavy version
- Orchestrator extension — new action types

**Specs:** to be written in Phase 6 (defer until we know whether Claude computer-use is mature enough to be the primary mechanism, or Playwright is)

**Estimated build:** 4 weeks for one dev, ~2 weeks parallel (per-platform connectors + heavy disclosure + auto-send graduation).

---

## Phase 7 — Polish + Distribution

**Goal:** Free open-source release. Anyone with a Mac/Linux/Windows can install, configure, and run.

**End-of-phase demo:**

1. `curl -fsSL https://personae.example/install.sh | bash` installs the tool, registers daemon, walks through onboarding.
2. `npm i -g personae` works as alternative install.
3. Signed macOS app downloadable from GitHub releases.
4. README has quickstart, screenshots, full conventions reference.
5. `LICENSE` is MIT.
6. GitHub Actions CI runs full test suite on PRs.
7. CONTRIBUTING.md describes how subagents-and-humans work together (per `docs/CONVENTIONS.md`).
8. Public landing page (separate repo) shows what the tool does + link to GitHub.

**What ships:**

- Distribution scripts (curl install, npm bin entry, signed mac app build)
- Full README + LICENSE + CONTRIBUTING + CHANGELOG
- GitHub Actions CI workflow
- Issue templates + PR template
- Optional: a small marketing site

**Estimated build:** 1–2 weeks for one dev.

---

## Cross-cutting feature: Persona Graph (avatar ↔ family/relations linking)

Avatars often refer to other people in their backstory — family members, friends, colleagues, partners. The Persona Graph is the structured representation of those relationships, and the path by which a referenced person can themselves become a fully-authored avatar.

### Phase 1.5 — Persona Graph: name-only family list (lightweight)

**Goal:** When authoring an avatar, capture family/relations as a structured list (name + relationship + optional one-line note), not a free-text blob. Renders into the avatar's `persona.md` automatically. No separate avatar records yet — these are just names the parent avatar refers to.

**End-of-phase artifact:**

- Avatar wizard step 2 (backstory) gains a "Family / relations" sub-form: array of `{ name, relationship, note? }` rows
- `persona.md` template renders this as a `## Family` section
- `PersonaInput` schema gains `family_relations?: Array<{ name: string; relationship: string; note?: string }>` (the existing free-text `family` stays as a fallback for unstructured cases)
- Detail page shows the family list and lets the operator edit/add/remove

**Estimated build:** ~3 days (schema additive, wizard form addition, detail UI, persona template change, migration of existing free-text `family` to keep it round-trip-clean).

### Phase 3 — Persona Graph: bidirectional relationship records

**Goal:** Family members listed by name in Phase 1.5 can be promoted to their own person records inside Memory's `people/<id>/`. Bidirectional links: if Maya's mother is "Anna," and we author Anna as her own avatar, the link is mutual — Anna's record knows Maya is her daughter. No persona.md duplication; the relationship lives in the graph.

**End-of-phase artifact:**

- "Promote to person" action on a family-relation row → creates a `people/<id>/` record with `identities.json`, empty per-platform folders
- Person record stores back-references: `{ avatar_relations: [{ avatar_id, relationship_to_them }] }`
- Memory's `loadContext` can include "what this person says about Anna" + "what Anna's record says about herself" when generating
- Operator can navigate from Maya's family list → Anna's person record

**Estimated build:** ~1 week (sits cleanly on top of Memory sub-spec, additive).

### Phase 5 — Persona Graph: family members as avatars themselves

**Goal:** A relation can be promoted from a person record to its own full avatar (with persona/voice/flux). Family members can interact with each other (in playground first; v2 in real platforms). Mother avatar replies to Daughter avatar's posts. Family-aware generation prompts ("you're talking to your sister, not a stranger").

**End-of-phase artifact:**

- "Promote person to avatar" action on a person record → kicks the person record into the avatar wizard, pre-filled with what we already know
- Playground gains a "family interaction" mode where two avatars converse
- Generation prompts include relationship context (`<relations>You are talking to ${their_name}, your ${relationship}.</relations>`)
- Cross-avatar memory: Anna's brain knows what Maya has said to her, Maya's brain knows what Anna has said back

**Estimated build:** ~1.5 weeks (touches Playground sub-spec + Generation prompt structure).

### What's NOT in the Persona Graph (deliberately)

- No automatic relationship inference from conversation (Phase 6+ at earliest, only with explicit operator confirmation per merge rule)
- No support for non-family relationships (friends, exes, colleagues) until family-linking proves out — same data model will absorb them later
- No social-graph visualization UI in v1 — the graph is editable as forms and rendered in markdown; a graph visualizer is a polish item

---

## Cross-cutting feature: Idea Pipeline (reference accounts → curated post ideas)

Avatars need a steady stream of post ideas. Operators identify "reference accounts" — public Instagram / X / TikTok / Threads accounts whose content style or topics fit the avatar — and a scheduled job pulls recent posts, distills them into idea cards (title + summary + suggested avatar-voice angle + category), and queues them in a curation inbox. Operator approves as-is, edits, or discards each card; approved ideas become drafts that go through the regular generation + HIL pipeline.

This is what differentiates Personae from "generate at random" tools — the avatar produces content informed by what's already working in its niche, instead of context-free prompts that produce generic output.

### Phase 4.5 — Idea Pipeline scaffold (manual ideas only, no scraping)

**Goal:** The idea inbox UI exists. Operators can manually paste an idea (URL, screenshot, or freeform text), Claude distills it into the standard card shape, the card sits in the inbox awaiting approval. Approved cards generate a draft post via Generation. No scraping yet.

**End-of-phase artifact:**

- New SQLite tables: `idea_cards` (id, avatar_id, title, summary, suggested_angle, category, source_url?, source_kind, status, created_at, resolved_at, draft_action_id?)
- Idea inbox UI in the dashboard — cards filterable by status (queued / approved / edited / discarded / drafted)
- Manual entry form: paste URL, paste raw text, or upload a screenshot (description-only — image not stored)
- Generation endpoint that takes raw input and returns the structured card shape
- Approve action: triggers Generation to produce a post draft → lands in the existing HIL queue with a back-reference to the idea card
- Edit-then-approve: operator edits the suggested angle before kicking off generation
- Audit trail: every draft carries `source_idea_card_id` so the operator can trace generated content back to its source

**Estimated build:** ~1 week, builds on Phase 4's Orchestrator + HIL queue.

### Phase 6.5 — Reference accounts + scheduled scraping

**Goal:** Operator configures reference accounts per avatar. A scheduled action `idea_scrape` runs every 2–4 hours per account (operator-tunable, e.g. 2h for high-volume accounts, 4–6h for slow ones). Uses the same Claude-computer-use mechanism Phase 6 brought online for real-platform connectors. Pulls recent public posts, distills each into idea cards.

**End-of-phase artifact:**

- New SQLite table: `reference_accounts` (id, avatar_id, platform, handle, scrape_interval_hours, last_scraped_at, last_post_seen_id, paused, notes)
- Reference accounts UI per avatar: add / remove / pause / set interval
- New action type in Orchestrator dispatch: `idea_scrape` — recurring per `reference_accounts` row
- Scrape handler uses Claude computer-use to navigate to the public profile, read the recent posts since `last_post_seen_id`, return structured post objects
- Distillation step (via Generation): post → idea card with category + suggested angle
- Cards land in the idea inbox (Phase 4.5 already built the UI)
- Per-card "view source" button → opens the original public URL in a new tab
- Operator can mute / unmute / change interval at any time

**Estimated build:** ~1.5 weeks, sits on top of Phase 6's platform connectors + Phase 4.5's idea inbox.

### Phase 7+ — Trend synthesis + multi-account aggregation

**Goal:** Once 5+ reference accounts exist for an avatar, surface cross-account patterns: "3 of your reference accounts posted about X this week" → one aggregated card with the angle the avatar would take. Suggest schedule slots based on when reference accounts typically post (operator's avatar tends to land posts when its reference accounts go viral).

**End-of-phase artifact:**

- "Themes" view: aggregated cards grouped by detected topic
- Optimal posting time recommendations
- Trending detector: flags topics that appear across multiple references

**Estimated build:** ~1 week, polish on top of Phase 6.5.

### Hard redlines for the Idea Pipeline

These are not negotiable. Same spirit as the parent design's redlines:

1. **No verbatim copying.** The card stores the operator-visible _angle_ (an instruction to the avatar's voice), not the raw scraped content. Generation explicitly rephrases through the avatar's persona — never a direct paste.
2. **Public accounts only.** No scraping behind login. No DMs. No private accounts. No paid-tier-only content. The configured handle must resolve to a publicly visible profile.
3. **ToS-respectful cadence.** Per-platform rate limits same as Phase 6's real-platform connector. If a platform's ToS explicitly forbids automated reading, the connector for that platform refuses to scrape (idea entries become manual-only).
4. **Source attribution in the audit log.** Every generated draft from an idea card has `source_idea_card_id` and the original `source_url`. Operators can trace any post back to what inspired it.
5. **Plagiarism guard in the UI.** Idea inbox warns: "This is inspired by `<source>`. Make sure your post is meaningfully different — same topic is fine, same wording is not." Generation is instructed to differentiate substantially from the source.
6. **No reference-account targeting based on engagement metrics.** We do NOT track "this account gets 100k likes per post — let's mimic them harder." That's the manipulation-extraction shape. Reference accounts are about topical fit, not ROI optimization.

### Why this lives outside Phase 1

This feature requires Generation (Phase 2), Orchestrator + HIL (Phase 4), and ideally the real-platform connector stack for scraping (Phase 6). Phase 4.5 brings the manual half (inbox + curation flow); Phase 6.5 brings the scrape half. Documented now so the SQLite schemas and HIL queue accommodate it from the start.

---

## Cross-cutting concerns (apply across all phases)

| Concern                                                                                                                          | Spec                                                 | Notes                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Hard redlines (no money tracking, no vulnerability mapping, mandatory disclosure, never deflect AI)                              | `docs/specs/2026-05-03-personae-parent-design.md` §3 | Enforced in code, never optional                                                             |
| Conventions (file headers, folder context.md, feature folder rich context.md, public exports, one concept per file, test layout) | `docs/CONVENTIONS.md`                                | Pre-commit-enforced from Phase 1 onward                                                      |
| Testing (5 layers, 90% line / 85% branch coverage on domain packages, recording adapter pattern, TDD workflow)                   | `docs/TESTING.md`                                    | TDD required from Phase 1 onward                                                             |
| Pre-commit pipeline (husky + lint-staged + oxlint + prettier + tsc + custom rule checks + vitest)                                | `docs/CONVENTIONS.md`                                | Set up in Phase 1                                                                            |
| Security in depth                                                                                                                | All sub-specs                                        | Banlist on fact extraction, no Anthropic API key (Claude Code SDK), API keys via OS keychain |

---

## Specs index (canonical reference)

| Path                                              | Subsystem                            | Status                                   |
| ------------------------------------------------- | ------------------------------------ | ---------------------------------------- |
| `docs/specs/2026-05-03-personae-parent-design.md` | Parent design + amendments           | Signed off · Amendment 1 (learning loop) |
| `docs/specs/2026-05-03-memory-store.md`           | `@personae/memory`                   | Draft                                    |
| `docs/specs/2026-05-03-generation.md`             | `@personae/generation`               | Draft                                    |
| `docs/specs/2026-05-03-orchestrator.md`           | `@personae/orchestrator`             | Draft                                    |
| _to come_                                         | `@personae/persona` (Persona Studio) | Phase 1                                  |
| _to come_                                         | `@personae/disclosure`               | Phase 4 (full)                           |
| _to come_                                         | `@personae/playground`               | Phase 5                                  |
| _to come_                                         | `@personae/platforms`                | Phase 6                                  |

---

## Brainstorm log

`docs/BRAINSTORM_STATE.md` — chronological list of every locked decision (currently #1 through ~#64) with rationale and links to diagrams.

## Diagrams index

`docs/diagrams/001` through `docs/diagrams/024` — one HTML file per visual brainstorm artifact. See `docs/BRAINSTORM_STATE.md` for the full index.

## Key locked decisions to know before opening any spec

1. Local installable, free, MIT, runs on operator's machine. Not SaaS.
2. SFW only. Commercial-API stack: Claude Code SDK + ElevenLabs + Replicate.
3. Standalone build. Not a fork of OpenClaw; we borrow patterns.
4. Files = source of truth. SQLite is cache + workflow state.
5. Concurrency = queue + flock hybrid. Atomic rename for full rewrites.
6. Cross-platform identity = person-first hybrid (per-platform chat folders + identity_map + people/<id>/).
7. Disclosure mandatory: bio prefix + caption hashtag in v1 (Phase 4); heavy disclosure in Phase 6.
8. HIL default ON. Default Approve / Edit / Skip / Reject-with-reason.
9. Six TS packages: `persona`, `memory`, `generation`, `orchestrator`, `disclosure`, `playground`.
10. Five-layer testing strategy + 90% coverage target on domain packages.

## Phase ordering rationale

- Phase 1 first because authoring is value-zero without the _thing_ to author. Operators get something to look at and edit.
- Phase 2 next because generation gives the avatar voice. CLI is the cheapest way to validate before building UI.
- Phase 3 next because memory makes the avatar consistent across conversations. Without it, every chat is amnesiac.
- Phase 4 next because the orchestrator + HIL + trainer make the system _learn_. Without it, the avatar is a static voice.
- Phase 5 next because playground gives the operator a way to _test_ before exposing to real platforms. The hardest-to-test moments are caught here.
- Phase 6 next because real-platform exposure is the highest-risk surface. Everything that came before serves to de-risk this.
- Phase 7 last because distribution is what turns a tool into a project. Don't ship until the previous 6 phases are stable.

---

## What happens next

**Right now:** Move to Phase 1 detailed implementation plan (`docs/plans/2026-05-03-phase-1-avatar-creation.md`) via the `superpowers:writing-plans` skill. That plan breaks Phase 1 into TDD-shaped steps each subagent can execute against.

**After Phase 1 plan written + approved:** Implementation begins. Subagents pick up pieces in parallel.

**After Phase 1 complete:** Update this document with phase status, then move to Phase 2 plan. Repeat through Phase 7.

This document is living. Edit it when scope shifts, when a phase ships, when a phase boundary moves. Date the edits.
