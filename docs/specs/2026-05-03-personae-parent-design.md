---
title: Personae — Parent Design
date: 2026-05-03
status: Signed off · Amendment 1 (operator-feedback learning loop added during Memory sub-spec brainstorm)
scope: Parent spec covering architecture, interfaces, and v1 scope. Sub-specs per subsystem to follow.
amendments:
  - "2026-05-03 amendment 1 — Add operator-feedback learning loop (Generate → Checker → HIL → Trainer). New per-user files (dont_do.md, do_more.md, trace_log.jsonl), new per-avatar file (lessons.md), new signal logs. Generation interface returns {reasoning, reply, extracted_facts}. See docs/diagrams/011-learning-loop.html."
---

# Personae — Parent Design

A local-installable, free, open-source tool that lets one operator author AI personas (personality, memory, voice, face) and validate them in a built-in Playground before any real-platform exposure. v1 is single-user, runs on the operator's own machine, and ships without any real-platform connector. v2 adds real-platform deployment (Instagram, Telegram, X, Gmail) via Claude computer-use.

## 1. Overview

### What this is

- **A tool, not a service.** Runs on the operator's machine. No SaaS, no servers, no multi-tenancy.
- **Free and open-source.** MIT license. Distributed via `curl install.sh` + `npm i -g personae` + a signed macOS app.
- **A persona authoring environment.** The operator defines avatars as a folder of `.md` and `.json` files. The tool exposes a UI on `localhost:7878` to author and run them.
- **A test harness for AI personas.** v1's primary surface is the **Playground** — a built-in chat/thread/email simulator that exercises the full orchestrator pipeline against fake or imported test users.

### What this is *not*

- **Not the OnlyFans-fraud playbook from the source blog.** Disclosure is mandatory and non-disableable. The data model excludes manipulation primitives (`lifetime_spend`, `tip_triggers`, `vulnerabilities`, gated nicknames). See §3 *Hard Redlines.*
- **Not adult-content-first.** SFW only. Commercial-API stack (Anthropic, ElevenLabs, Replicate/fal). Adult content is impossible with these providers and not in scope.
- **Not a CRM for emotional manipulation.** Per-user data tracks relationship continuity (facts, likes, boundaries, timeline) — never extraction targeting.
- **Not a real-platform automation tool in v1.** Playwright IG control was dropped; v2 replaces it with Claude computer-use.

### Target operator

A single technical user running the tool on their own laptop. v1 is for the operator who:
- Wants to design AI personas with full control over voice, identity, and behavior
- Wants to validate persona behavior at scale (hundreds of test messages) before any real-world contact
- Is comfortable with `pnpm install` and reading config files
- Will read this design before implementing

A SaaS variant is explicitly out of scope. If demand emerges, the storage abstraction and per-record `tenant_id` design choices below make a future SaaS port a clean lift, not a rewrite.

## 2. Goals & non-goals

### v1 goals

1. **Persona authoring** — Operator can define an avatar via a wizard. Output: `persona.md` + `voice.md` + `flux.md` per avatar on disk, validated against a schema, editable.
2. **Persistent memory** — Per-platform chat folders + per-person shared-fact records, all on disk in the operator's home directory. Cross-platform identity links via `identity_map.jsonl`.
3. **Generation** — Claude (text), ElevenLabs (voice), Flux via Replicate/fal (image). Voice rules enforced post-generation.
4. **Playground** — Three test-user origins × three interaction modes (DM / Thread / Email). Same orchestrator pipeline as future real platforms.
5. **Disclosure** — Bio prefix and content-tag (e.g. `#AIgenerated`) injection is built into the send pipeline as middleware. Cannot be disabled.
6. **Auditability** — Every action recorded in SQLite with timestamps, cost, latency. Operator inspects via the dashboard.
7. **Operator approval gating (HIL)** — Default ON. Every outbound message sits in an approval queue until the operator clicks Approve / Edit / Skip.

### v1 non-goals

- No real-platform connectors (Instagram, Telegram, X, Gmail, Discord) — those are v2.
- No multi-tenant SaaS, no auth, no billing, no abuse moderation infrastructure.
- No content moderation beyond the voice-rules enforcer and the disclosure middleware.
- No mobile apps, no browser extensions.
- No telemetry phone-home, no analytics, no crash reporting.
- No fine-grained roles / permissions — single-operator tool.

### v2 goals (out of scope for this spec, sketched only)

- Real-platform connectors driven by Claude computer-use rather than Playwright snapshot-refs. Generic vision-and-action loop applies to IG/TG/X/Gmail with one mechanism.
- Heavy disclosure layer: C2PA metadata, image watermark, voice-note tone, first-DM disclosure line.
- Cross-platform broadcast (post the same content to multiple platforms with platform-appropriate adaptation).
- Fuzzy-match identity merge suggestions (currently manual + self-disclosure only).
- Auto-send mode (HIL=OFF) graduation per avatar after operator has reviewed N actions without issues.

## 3. Hard redlines

These boundaries distinguish this tool from the source blog's fraud playbook. They are enforced in code, not in policy. Any feature request that crosses one of these gets refused.

1. **Disclosure cannot be disabled.** No flag, no per-avatar override, no "trust mode." v1 disclosure = bio prefix + content hashtag. Non-negotiable.
2. **No money / spend tracking per user.** No `lifetime_spend`, `tip_amount`, `revenue_per_fan`, or any field that implies extraction tracking.
3. **No vulnerability mapping.** `boundaries.md` is for *respecting* boundaries the user has stated. It is not a "where they can be pressed" map. The fact extractor's prompt explicitly excludes "perceived vulnerabilities" and "spending behavior."
4. **No nickname or behavior gating on monetary actions.** Catchphrases are voice rules, not gated rewards.
5. **No "pretend not to be AI" affordance.** If asked "are you AI," the avatar must answer honestly. There will not be a "deflect" mode.
6. **Operator-confirmed identity merges only.** No silent auto-merging across platforms. Incorrect merges corrupt persistent identity, so we always ask.
7. **No adult-content tier.** SFW only. The commercial-API stack does not support it; the tool follows.

## 4. Tech stack

| Concern | Decision |
|---|---|
| Language | TypeScript |
| Runtime | Node 22+ |
| Workspace | pnpm monorepo |
| Frontend | React 19 + Vite |
| Backend | Hono on `localhost:7878` |
| Storage (structured) | SQLite via Drizzle ORM (`~/.personae/db.sqlite`) |
| Storage (per-avatar) | Markdown + JSON files under `~/.personae/avatars/<name>/` |
| Browser automation (v2) | Claude computer-use (deferred) |
| Generation APIs | Anthropic (Claude) · ElevenLabs (voice) · Replicate or fal.ai (Flux) |
| Distribution | `curl install.sh` + `npm i -g personae` + signed macOS app (post-v1) |
| Daemon | launchd (mac) · systemd (linux) · Task Scheduler (win) |
| License | MIT |

## 5. Architecture

### 5.1 Five-layer model

The system is layered. Each layer depends only on the one below it. **No upward calls.** Diagram: `docs/diagrams/005-architecture-overview.html`.

| Layer | Contains | Talks to |
|---|---|---|
| 1. Frontend | React 19 + Vite UI | Layer 2 via HTTP + SSE |
| 2. API | Hono routes, validation | Layer 3 |
| 3. Domain Services | The 7 subsystem packages | Layer 4 |
| 4. Adapters | Anthropic SDK · ElevenLabs SDK · Replicate / fal SDK · (v2: computer-use) · Drizzle · `node:fs` | Layer 5 |
| 5. External | Anthropic API · ElevenLabs API · Replicate API · filesystem · SQLite · OS daemon | (origin) |

The dependency rule is what makes the system testable: any subsystem can be exercised against fake adapters (in-memory SQLite, recorded Anthropic responses, deterministic Flux stubs) without touching the network.

### 5.2 Process model

One Node process owns:
- The Hono HTTP server (UI traffic on `localhost:7878`)
- The scheduler tick loop (`setInterval(tick, 30_000)`)
- The inbox poller loop (per active avatar — playground "inbox" in v1; real platforms in v2)
- The cold summarizer (daily job consolidating chat history → likes/dislikes/timeline updates)
- The generation worker (concurrency-limited Claude/ElevenLabs/Replicate calls)
- (v2) Per-avatar Playwright/computer-use child processes

Durability lives in SQLite, not in the Node process memory. Recovery on backend restart re-pendings any orphaned `claimed`/`running` rows in `scheduled_actions`. Diagram: `docs/diagrams/004-scheduler-runtime.html`.

### 5.3 Subsystem decomposition (7 packages)

Each subsystem is one TypeScript package in the pnpm workspace. **Each gets its own sub-spec drilled into in a subsequent brainstorm session.** Once approved, sub-specs are dispatchable to subagents in parallel.

| # | Package | Purpose | Talks to |
|---|---|---|---|
| ① | `@personae/persona` | CRUD on `persona.md` / `voice.md` / `flux.md`. Templates, validation, suggestions. | fs adapter |
| ② | `@personae/memory` | `identity_map.jsonl` · `people/` · `platforms/` folder layout · fact extractor · cold summarizer. | fs · drizzle · generation (for fact extraction) |
| ③ | `@personae/generation` | Claude reply / caption · Flux image · ElevenLabs voice · voice rules enforcer · cost tracking. | anthropic · elevenlabs · replicate adapters |
| ④ | `@personae/orchestrator` | Scheduler tick · action chooser · HIL gate · inbox poller · all internal loops. | persona · memory · generation · disclosure · playground · drizzle |
| ⑤ | `@personae/disclosure` | Bio prefix + content hashtag. v2: C2PA, watermark, voice tone, first-DM line. | nothing (pure function) |
| ⑥ | `@personae/playground` | In-process fake "platform". 3 test-user origins × 3 interaction modes. v1's primary user surface. | memory (read test users from people/), generation (parse paste-imports) |
| ⑦ | `@personae/platforms` (v2) | Real-platform connectors via Claude computer-use. **Out of scope for v1.** | (v2 — adapter spec deferred) |

Of the seven, the v2-only `@personae/platforms` is documented in the parent spec for context but is not part of v1 implementation work.

### 5.4 Subsystem interaction contracts

The minimum each subsystem must expose to its callers. Sub-specs flesh these out with full TypeScript signatures, error types, and edge cases.

```typescript
// @personae/persona
export interface PersonaRepo {
  create(input: PersonaInput): Promise<AvatarId>;
  read(avatarId: AvatarId): Promise<AvatarConfig>;  // bundle of persona/voice/flux
  update(avatarId: AvatarId, patch: PersonaPatch): Promise<void>;
  list(): Promise<AvatarSummary[]>;
  validate(input: PersonaInput): ValidationResult;
}

// @personae/memory
export interface MemoryStore {
  resolveIdentity(platform: Platform, handle: string): Promise<PersonId | null>;
  createPerson(platform: Platform, handle: string): Promise<PersonId>;
  mergePersons(a: PersonId, b: PersonId): Promise<PersonId>;  // operator-confirmed only
  loadContext(personId: PersonId, platform: Platform, handle: string): Promise<ContextBundle>;
  appendMessage(personId: PersonId, platform: Platform, handle: string, msg: Message): Promise<void>;
  extractAndAppendFacts(personId: PersonId, msg: Message): Promise<FactDelta>;
  summarizeDaily(avatarId: AvatarId): Promise<void>;  // background job
}

// @personae/generation
export interface Generator {
  // Amendment 1: returns reasoning + reply + extractedFacts in one structured-output call.
  // The reasoning trace is stored to per-user trace_log.jsonl and shown to the operator in HIL.
  generateReply(input: ReplyInput): Promise<{ reasoning: string; text: string; extractedFacts: FactDelta }>;
  generateCaption(input: CaptionInput): Promise<{ reasoning: string; text: string }>;
  generateImage(input: ImageInput): Promise<{ path: string }>;
  generateVoiceNote(input: VoiceInput): Promise<{ path: string }>;
  enforceVoiceRules(text: string, rules: VoiceRules): VoiceRulesResult;
  // Amendment 1: trainer uses Claude to distill operator-feedback signals into lessons.
  distillLessons(input: TrainerInput): Promise<{ perUser: Map<PersonId, LessonDelta>; perAvatar: LessonDelta }>;
}

// @personae/disclosure
export interface Disclosure {
  bioPrefix(bio: string, tagline: string): string;          // "🤖 AI | …"
  captionDisclose(caption: string): string;                 // appends \n\n#AIgenerated
  // v2: watermarkImage, embedC2PA, voiceTone, firstDmLine
}

// @personae/orchestrator
export interface Orchestrator {
  tick(): Promise<void>;                                    // scheduler heartbeat
  enqueueScheduledAction(input: ScheduledActionInput): Promise<ActionId>;
  pollInbox(avatarId: AvatarId, platform: Platform): Promise<void>;
  hilApprove(itemId: HilQueueId): Promise<void>;
  hilEdit(itemId: HilQueueId, replacement: string): Promise<void>;
  hilSkip(itemId: HilQueueId): Promise<void>;
  // Amendment 1: reject-with-reason captured for trainer.
  hilReject(itemId: HilQueueId, reason: string): Promise<void>;
  pauseAvatar(avatarId: AvatarId): Promise<void>;
  pauseAll(): Promise<void>;
  recoverOnStartup(): Promise<void>;                        // re-pending orphaned claims
  // Amendment 1: trainer fires on N=20 approved | M=5 rejected | K=10 edited | hourly | on-demand.
  runTrainer(avatarId: AvatarId, trigger: "thresholds" | "hourly" | "manual"): Promise<TrainerRunResult>;
}

// @personae/playground
export interface Playground {
  listTestUsers(avatarId: AvatarId): Promise<TestUser[]>;
  createTestUser(input: TestUserInput): Promise<TestUserId>;       // source A — hand-built
  importFromBrain(personId: PersonId): Promise<TestUserId>;        // source B — from people/
  importFromPaste(input: PasteInput): Promise<TestUserId>;         // source C — Claude-parsed
  startSession(input: SessionInput): Promise<SessionId>;           // (avatar, testUser, mode)
  send(sessionId: SessionId, fromTestUser: string): Promise<void>; // routes through orchestrator
  resetState(sessionId: SessionId): Promise<void>;
  jumpForward(sessionId: SessionId, days: number): Promise<void>;  // simulation control
}
```

These five+two interfaces are the parallelization seams. Once a sub-spec is approved, that subsystem's subagent works against this contract. Other subagents stub the contract during their own development.

> **Type definitions** referenced above (`PersonaInput`, `AvatarConfig`, `Message`, `FactDelta`, `ContextBundle`, `PasteInput`, etc.) are defined in their owning subsystem's sub-spec. The parent spec deliberately keeps signatures at the boundary level — sub-specs flesh them out with full TypeScript types, error shapes, and edge-case behavior. A shared `@personae/types` package will hold the cross-subsystem types (e.g. `AvatarId`, `PersonId`, `Platform`, `Message`) once sub-specs are written.

## 6. Data flows (canonical)

End-to-end flows are captured visually in the diagrams. The parent spec only lists them; sub-specs detail step-by-step behavior.

| Flow | Diagram | Used by |
|---|---|---|
| Cross-platform identity resolution | 001 | Memory · Orchestrator |
| Inbound DM (12 steps) | 002 | Orchestrator (covers playground Mode 1 + future real platforms) |
| Outbound scheduled post (9 steps) | 003 | Orchestrator |
| Scheduler runtime / tick / recovery | 004 | Orchestrator |
| 5-layer architecture & dependencies | 005 | All — read once |
| Spec dispatch plan (parent + sub-specs) | 007 | Subagents |
| Playground pivot scope shift | 008 | Reading order: 008 then 009 |
| Playground sources × modes composition | 009 | Playground · Orchestrator |

The "build roadmap" diagram (006) is **superseded** by 007 — the unit of work is now a subsystem sub-spec, not a calendar week.

## 7. Filesystem layout

```
~/.personae/
├── config.json                                  # API keys (encrypted via OS keychain),
│                                                # operator preferences
├── db.sqlite                                    # scheduled_actions, audit_log, hil_queue,
│                                                # cost_log, fan_index (cache)
├── logs/                                        # local-only operator logs
│
└── avatars/
    └── maya/
        ├── persona.md                           # backstory, voice rules, forbidden topics
        ├── voice.md                             # voice clone id, voice rules detail
        ├── flux.md                              # locked descriptors, seed ranges, LoRA path
        ├── identity.json                        # name, tagline, timezone, locale
        ├── assets/                              # generated images, voice notes
        ├── (v2) playwright-profile/             # per-avatar browser profile (deferred)
        │
        ├── identity_map.jsonl                   # (platform, handle) → person_id
        │
        ├── platforms/
        │   ├── playground/
        │   │   └── <test_user_id>/
        │   │       ├── chat.jsonl
        │   │       └── state.json
        │   │
        │   └── (v2) instagram/
        │       └── <ig_handle>/
        │           ├── chat.jsonl
        │           └── state.json
        │
        ├── lessons.md                       # AMENDMENT 1: cross-user lessons
        │                                     # learned (avatar-wide patterns to
        │                                     # avoid/repeat — distilled by trainer)
        │
        ├── signals/                          # AMENDMENT 1: operator-feedback signals
        │   ├── approved.jsonl                # one line per approved reply
        │   ├── edits.jsonl                   # one line per edit (draft → final diff)
        │   └── rejects.jsonl                 # one line per rejection (with reason)
        │
        └── people/
            └── <person_id>/
                ├── identities.json              # all platforms+handles for this person
                ├── facts.md                     # biographical facts (additive only)
                ├── likes.md                     # what gets positive engagement
                ├── dislikes.md                  # what shuts them down
                ├── boundaries.md                # explicit "don't touch" topics
                ├── timeline.md                  # relationship arc, milestones
                ├── dont_do.md                   # AMENDMENT 1: per-user negative memory
                ├── do_more.md                   # AMENDMENT 1: per-user positive patterns
                └── trace_log.jsonl              # AMENDMENT 1: reasoning traces — what AI
                                                 # thought + outcome (approved/edited/rejected)
```

`fan_index` table in SQLite caches the index for fast dashboard queries. Source of truth is always the per-person folder.

## 8. SQLite schema (essential tables)

Sub-specs add column-level detail; parent spec lists tables and their purpose.

| Table | Purpose | Owner |
|---|---|---|
| `avatars` | One row per avatar (id, name, tagline, timezone, created_at, paused) | persona |
| `scheduled_actions` | Cron-triggered actions (id, avatar_id, type, payload, next_run_at, state, attempts) | orchestrator |
| `hil_queue` | Pending operator approvals (id, avatar_id, draft, target_user, created_at, status) | orchestrator |
| `audit_log` | Every action with timestamps + cost + latency (id, ts, avatar_id, action_type, target, result, cost_usd, latency_ms) | orchestrator (writes from all) |
| `cost_log` | Aggregated daily cost per avatar (avatar_id, date, claude_usd, elevenlabs_usd, replicate_usd) | generation |
| `fan_index` | Cache of per-person summary for dashboard scan | memory |
| `playground_sessions` | Active playground sessions (id, avatar_id, test_user_id, mode, created_at) | playground |

## 9. v1 success criterion

> Operator can create a persona, run it against ≥ 3 simulated users in the Playground across all 3 modes (DM / Thread / Email) for ≥ 100 messages without off-character output, with all facts/likes/dislikes/boundaries auto-extracted to the right `people/<id>/` records, and the audit log showing every step with cost + latency.

Concretely measurable: with HIL=ON, an operator should be able to spend ~30 minutes in the playground and walk away with confidence the persona behaves consistently. The audit log + brain inspector should show every step.

## 10. What ships and what doesn't (v1)

**Ships:**
- Install script + daemon registration
- Onboarding wizard (API keys + preferences)
- Avatar creation wizard (5 steps in v1: identity, backstory, voice, face, schedule-template). The "Connect Instagram" step from the original 6-step design is deferred to v2 along with the platform connector.
- Playground (3 sources × 3 modes, full state inspector)
- Persona / Memory / Generation / Disclosure / Orchestrator / Playground subsystems
- HIL approval inbox in dashboard
- Audit log UI + cost dashboard
- Kill switches (per-avatar pause, global pause)
- README + LICENSE (MIT)

**Does not ship in v1:**
- Real-platform connectors (Instagram, Telegram, X, Gmail, Discord)
- Auto-send mode (HIL=OFF)
- Heavy disclosure (C2PA, watermark, voice tone, first-DM line)
- Fuzzy-match identity merge suggestions
- LoRA fine-tuning (operator can train manually, optional wizard step)
- Multi-tenant / SaaS variant
- Telemetry, crash reporting, analytics
- Mobile app, browser extension

## 11. Risks and how the design addresses them

| Risk | Mitigation in design |
|---|---|
| Persona drifts off-character on long sessions | Voice rules enforcer (deterministic regex/count check) post-generation. Fail twice → escalate to HIL queue. |
| Operator accidentally creates manipulation primitives in `brain.md` | Schema-validated additive markdown. Fact extractor's prompt explicitly excludes vulnerability/spend fields. Hard redline #2/#3. |
| Cross-platform identity gets corrupted by silent merge | All merges operator-confirmed. Hard redline #6. |
| Backend crashes mid-action, scheduled actions get lost | SQLite durability + `recoverOnStartup()` re-pendings orphaned claims. Diagram 004. |
| Generation costs spike uncontrolled | Cost tracking per call to `audit_log.cost_usd` + daily aggregate in `cost_log`. Operator can set per-avatar daily caps (post-v1). |
| Subagent builds against shifting contract | All public interfaces locked in §5.4 before any sub-spec is dispatched. Adapter interfaces (not direct SDK) make subsystems independently testable. |
| Playground tests don't catch real-world behavior | Playground modes 1-3 cover the dominant interaction shapes. v2 adds real platforms with the same pipeline — code is shared, validation transfers. |

## 12. What sub-specs come next

Each is a self-contained brainstorm + spec session. Order is the recommended one (front-loads the riskiest unknowns); subagents can begin once their sub-spec is approved, in parallel with others.

1. **Playground (`@personae/playground`)** — biggest user-facing surface. Drill in here next session.
2. **Memory Store (`@personae/memory`)** — most files touched, most readers depend on it.
3. **Generation (`@personae/generation`)** — Claude prompts are the long-tail engineering.
4. **Orchestrator (`@personae/orchestrator`)** — wires everything; finalize HIL/retry/kill mechanics.
5. **Persona Studio (`@personae/persona`)** — low complexity, fast to spec.
6. **Disclosure (`@personae/disclosure`)** — v1 is 5 lines, ~30-min spec.
7. **Platforms (v2)** — out of scope for parent spec sign-off.

## 13. Decision log

The full chronological decision log lives in `docs/BRAINSTORM_STATE.md`, including the 30 locked decisions with rationale and superseded/historical entries. This spec is the consolidated current truth.

## 14. Open questions for parent-spec sign-off

1. **Tool name** — currently working name `personae`. Any final decision before we write sub-specs and lock package names? (Affects: npm package, CLI binary, default workspace dir `~/.personae/`, GitHub repo name.)
2. **Backend port** — currently `7878`. Confirm or override.
3. **Anything in this parent spec you want to change** before sub-specs reference it?

After sign-off, this spec is the canonical reference. Sub-specs may extend it but cannot contradict it. Sub-spec drill order recommended in §12.
