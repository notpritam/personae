# Brainstorm State

Running state of the design. Updated each session as decisions land. The latest entry is the current truth.

**Started:** 2026-05-03
**Current phase:** Brainstorming (per `superpowers:brainstorming` skill)
**Next phase:** Write parent spec → write per-subsystem specs → write implementation plan

---

## Locked decisions (chronological)

Each decision links to the discussion notes that justify it. If a decision conflicts with a later one, the later one wins and the earlier one gets a `~~strikethrough~~` and a "superseded by" note.

### Strategy

| # | Decision | Notes |
|---|---|---|
| 1 | **Local installable tool, free open-source, MIT license** — not SaaS. Each user runs it on their own machine. | Eliminates multi-tenant complexity, T&S burden, infra cost. User-IP-per-avatar protects against IG mass-bans. Distribution model = OpenClaw-style. |
| 2 | **SFW only.** Commercial-API stack (Stripe, Anthropic, ElevenLabs, Replicate/fal). | Adult content is impossible without self-hosting *every* layer. Stripe + Anthropic + Vercel won't carry it. SFW path = fastest, smallest compliance surface. |
| 3 | **Standalone build** — borrow OpenClaw patterns, no runtime dependency. | OpenClaw is horizontal (general assistant). We are vertical (IG persona orchestrator). Their abstractions don't fit our control-plane UI. |
| 4 | **Disclosure is mandatory and non-disableable in v1.** | v1 disclosure = bio prefix `🤖 AI \| <tagline>` + caption hashtag `#AIgenerated`. Five lines of code. Heavy disclosure (C2PA, image watermark, voice tone, first-DM line) deferred to v2. Without disclosure this is the fraud tool — not negotiable. |

### Tech stack

| # | Decision | Notes |
|---|---|---|
| 5 | **TypeScript + Node 22+** | Best Playwright/ElevenLabs/Anthropic SDK ecosystem. Frontend & backend share types. |
| 6 | **pnpm workspace monorepo** | Validated by OpenClaw's same choice at scale. |
| 7 | **React 19 + Vite** (frontend) | User preference. Modern, fast dev loop. |
| 8 | **Hono** (backend) on `localhost:7878` (port TBC) | Lightweight, lifts to any host, fast. |
| 9 | **SQLite + Drizzle ORM** | Local-first; same schema runs on Postgres if we ever ship a hosted variant. |
| 10 | **Playwright (Chromium)** for browser automation | Per-avatar managed profile, isolated from user's real Chrome. Snapshot-ref actions, not CSS selectors (lesson from a decade of dead IG-automation tools). |
| 11 | **Three-tier distribution:** `curl install.sh` + `npm i -g personae` + signed macOS app | Same playbook as OpenClaw. Daemon registered via launchd/systemd/Task Scheduler. |

### Data model

| # | Decision | Notes |
|---|---|---|
| 12 | **Per-avatar workspace** at `~/.personae/avatars/<name>/` containing `persona.md`, `voice.md`, `flux.md`, `playwright-profile/`, `assets/`. | Markdown for human-editable agent definitions, mirrors OpenClaw's pattern. |
| 13 | **Cross-platform identity = person-first hybrid model.** Per-platform chat folders + `identity_map.jsonl` + `people/<person_id>/` for shared facts/likes/boundaries/timeline. | Diagram: `docs/diagrams/001-identity-model.html`. Avoids treating same human as multiple users when they switch IG → TG → Gmail. |
| 14 | **Per-user folder schema** (under `platforms/<platform>/<handle>/` and `people/<person_id>/`): `state.json`, `chat.jsonl`, `facts.md`, `likes.md`, `dislikes.md`, `boundaries.md`, `timeline.md`. | Two-tier: `_index.jsonl` for fast scans, folder for deep context. |
| 15 | **Linking mechanisms in v1:** self-disclosure detection + manual merge in dashboard. Fuzzy match + email match deferred to v2. | Hard rule: never auto-merge silently — operator-confirmed only. |
| 16 | **Explicitly excluded from data model:** `lifetime_spend`, `tip_triggers`, `vulnerabilities`, gated nicknames (e.g. `"daddy" only after $50 tip`). | These are manipulation primitives from the source blog. Not building them. The fact extractor's prompt explicitly excludes "perceived vulnerabilities" and "spending behavior." |

### Behavior

| # | Decision | Notes |
|---|---|---|
| 17 | **Two canonical flows in v1:** inbound DM, scheduled outbound post. | Comments, mentions, reels, lives, stories with polls = v2. |
| 18 | **12-step inbound DM pipeline** — see `docs/diagrams/002-inbound-dm-flow.html`. | Identity lookup is step 1 (uses decision #13). |
| 19 | **Voice rules enforcer** — deterministic regex/count check on every Claude output. | ~30 LoC. Catches drift cheaply. Fail once → regenerate. Fail twice → escalate to HIL queue. |
| 20 | **Human-in-loop default ON for v1.** Every outbound message/post sits in a dashboard inbox until operator clicks Approve/Edit/Skip. Per-avatar `auto_send` toggle once operator has reviewed ~50 actions. | Slower, hand-approved cadence reads more human (anti-ban property). |
| 21 | **Fact extraction is additive and explicit.** Same Claude call that generates the reply also returns a JSON of new facts. Background "cold summarizer" job runs daily to update `likes.md` / `dislikes.md` / `timeline.md` from accumulated `chat.jsonl`. | Old facts never overwritten. User can edit/delete via dashboard. |

### Architecture

| # | Decision | Notes |
|---|---|---|
| 22 | **One Node process** for backend + all 6 core services. Not microservices. Crisp module boundaries inside one process. | v1 doesn't need split processes. Each subsystem is one TS package in the pnpm workspace. |
| 23 | **The 6 subsystems:** Persona Studio · Memory Store · Generation Layer · Platform Connector · Orchestrator/Scheduler · Disclosure Middleware. Plus the Control Plane UI. | Each gets its own package and its own design sub-spec when we drill in. |
| 24 | **Scheduler runs in-process inside the backend Node app.** Durable via `scheduled_actions` SQLite table. OS daemon (launchd/systemd) keeps backend alive. Action lifecycle: `pending → claimed → running → done \| failed`. Recovery on startup re-pendings any orphaned `claimed`/`running` rows. | Diagram: `docs/diagrams/004-scheduler-runtime.html`. No external cron, no Redis, no separate process. Atomic claim via SQLite `UPDATE...RETURNING`. |
| 25 | **5-layer architecture with downward-only dependencies.** Frontend → API → Domain Services → Adapters → External. Domain layer = 6 TS packages: `@personae/persona`, `@personae/memory`, `@personae/generation`, `@personae/orchestrator`, `@personae/disclosure`, `@personae/platforms`. Orchestrator is the conductor (calls all others). Disclosure and Platforms are leaves. | Diagram: `docs/diagrams/005-architecture-overview.html`. Adapter interfaces (not SDK direct calls) make every subsystem testable against fakes. |
| 26 | **Build is parallelizable, not sequential.** With multiple subagents, the unit of work is a subsystem sub-spec, not a calendar week. Sequential roadmap (diagram 006) superseded by spec-dispatch model (diagram 007). Each sub-spec must be deep enough that a subagent can implement without further clarification. | Parent spec covers architecture + interfaces; sub-specs cover internals per subsystem. |
| 27 | **Drop Playwright IG connector from v1.** Real-platform exposure deferred to v2. v2 plan = use Claude computer-use (vision-based browser control) instead of Playwright snapshot-refs — generalizes to TG/X/Gmail with one mechanism. | Diagram: `docs/diagrams/008-playground-pivot.html`. Eliminates IG ban risk, ToS exposure, and the brittle ARIA-snapshot maintenance burden from v1. |
| 28 | **Add Playground subsystem (`@personae/playground`)** as v1's primary user-facing surface. In-process fake "platform" that lets operator test avatars against simulated users — same orchestrator pipeline, no real-platform exposure. | Diagram: `docs/diagrams/009-playground-expanded.html`. The validation tool that replaces the 7-day IG soak test for v1. |
| 29 | **Three test-user origins in playground:** (A) hand-built fake via form, (B) imported from existing `people/<id>/` brain records, (C) manual paste of real-user bio + captions parsed by Claude into a fake-user record. Source C is paste-only — no automated scraping, no platform API calls. | Operator-driven import keeps v1 inside the no-real-platform-connector rule. |
| 30 | **Three platform interaction modes in playground:** Mode 1 — DM chat (IG/TG/X/Discord DMs); Mode 2 — Public thread reply (IG comments / X replies / YT comments); Mode 3 — Long-form email (Gmail). All three modes route through the same orchestrator + memory + generation + disclosure pipeline. Differences: generation prompt template, voice rules emphasis, disclosure shape, UI rendering. | Adding new platforms in v2 = adding a mode template, not a new pipeline. |

### Conventions & quality (locked at parent-spec sign-off)

| # | Decision | Notes |
|---|---|---|
| 31 | **Parent design spec signed off** by operator on 2026-05-03. Canonical reference at `docs/specs/2026-05-03-personae-parent-design.md`. Sub-specs may extend but cannot contradict. | Drilling into sub-specs starts next session — Playground first. |
| 32 | **Three code conventions enforced via pre-commit:** Rule 1 — every TS/TSX/MD file has a 2-line description header. Rule 2 — every folder has a `context.md` (minimal template). Rule 3 — every feature folder uses richer `context.md` template (purpose · public API · internal flows · dependencies · relations · tests). | Full text in `docs/CONVENTIONS.md`. Custom enforcement scripts: `scripts/lint-file-headers.ts`, `scripts/lint-folder-context.ts`. |
| 33 | **Pre-commit pipeline:** husky → lint-staged (prettier + oxlint --fix) → oxlint full → tsc --noEmit (changed) → file-header check → folder-context check → vitest related --run. Target wall-clock <8s for typical 5-file commit. | Long-running checks (full suite, e2e, security) run in CI on push, not pre-commit. |
| 34 | **Strict typing:** no `any`, explicit return types on exports, no floating promises, no circular imports, no unused vars. Standard oxlint config plus these. | Configured in `oxlintrc.json` at workspace root. |
| 35 | **TDD is required, not optional.** Every sub-spec implementation plan starts with failing tests. Per the `superpowers:test-driven-development` skill. Tests-first / minimum-impl / refactor cycle. | Implementation plans (`writing-plans` output) explicitly enumerate test-first steps. |
| 36 | **Five-layer testing strategy:** unit + integration + end-to-end + golden + cost-replay. Coverage target: 90% lines / 85% branches on domain packages. | Full strategy in `docs/TESTING.md`. Recording adapter pattern wraps Anthropic/EL/Replicate so CI runs offline against fixtures. |
| 37 | **Tooling:** vitest (tests) · oxlint (lint) · prettier (format) · husky + lint-staged (hooks) · tsc (typecheck) · custom scripts for rule 1+2+3. | All Node-ecosystem, no extra runtimes. |

### Operator-feedback learning loop (cross-cutting, added during Memory sub-spec brainstorm)

| # | Decision | Notes |
|---|---|---|
| 38 | **Add operator-feedback learning loop** as a v1 cross-cutting feature. Generate → Checker → HIL → Operator (Approve / Edit / Reject + reason) → Trainer → updates per-user `dont_do.md` + `do_more.md` + cross-user `lessons.md`. Self-improvement via accumulated prompt context, not model fine-tuning. | Diagram: `docs/diagrams/011-learning-loop.html`. Scope = option B (full per-user feedback loop with reasoning traces). |
| 39 | **Generate-call shape changes:** Claude returns `{reasoning, reply, extracted_facts}` in a single structured-output call. Reasoning is shown to the operator in the HIL queue and stored in per-user `trace_log.jsonl` for later review. ~10% extra tokens per generation. | Affects Generation sub-spec interface. |
| 40 | **Trainer triggers (any of):** N=20 approved replies · M=5 rejections (lower threshold — rejections matter more) · K=10 edits · hourly fallback if any pending signals · operator on-demand from dashboard. Per-avatar trainer run consumes signals and uses Claude to distill lessons; outputs go to per-user + cross-user memory files. | Lives in Orchestrator subsystem; reads/writes Memory subsystem files. |
| 41 | **New per-user files** (Memory subsystem): `dont_do.md`, `do_more.md`, `trace_log.jsonl`. **New per-avatar files:** `lessons.md`. **New signal logs:** `approved.jsonl`, `edits.jsonl`, `rejects.jsonl` (under `avatars/<name>/signals/`). | Updates parent spec §7 filesystem layout. |
| 42 | **Context bundle (decision 4 amendment):** add `dont_do.md` (full) + tail of `lessons.md` (last 10 entries) to the always-loaded set. ~200–500 extra tokens per reply. | Decision 4 stays fixed-window+reactivation; this is an additive amendment. |
| 43 | **Checker step (between Generation and HIL):** deterministic — voice rules + boundaries.md + forbidden-topics + per-user `dont_do.md` regex match. No extra Claude call in v1. Failure → mark draft "needs revision" in HIL queue with reason. | Owns: Disclosure subsystem extension OR new module — to be decided in Disclosure / Orchestrator sub-spec. |

### Memory Store sub-spec (decisions during brainstorm)

| # | Decision | Notes |
|---|---|---|
| 44 | **Memory D1 — files = source of truth, SQLite = cache.** All per-person and per-platform records as `.md`/`.json`/`.jsonl` on disk. SQLite holds derived `fan_index` + workflow state (audit/scheduled/HIL/cost). Rebuildable from disk. | Diagram 012. |
| 45 | **Memory D2 — concurrency: queue + flock hybrid.** Per-avatar in-process write queue (concurrency=1) inside backend. Plus advisory `flock` for cross-process safety (CLI commands, future workers). Atomic rename for full rewrites. | Diagram 013. |
| 46 | **Memory D3 — identity_map = jsonl + SQLite cache.** `~/.personae/avatars/<name>/identity_map.jsonl` is canonical. SQLite `identity_index` is a derived cache rebuilt from the file on startup if drift detected. | Diagram 014. |
| 47 | **Memory D4 — context bundle = fixed window + reactivation.** Last 10 messages + last 5 timeline entries + always-loaded summaries (persona/voice/facts/likes/dislikes/boundaries/state.json). If `last_seen > 7 days`, expand timeline tail to 15 entries. Plus `dont_do.md` + tail of `lessons.md` per amendment 1. ~2500-4500 tokens per call. | Diagram 015. |
| 48 | **Memory D5a — fact schema = structured markdown v2.** Strict line format with sub-bullets for confidence / first-observed (with quote) / confirmations / mode / last-validated. Operator-readable + parseable + git-diff-friendly. `~~strikethrough~~ [superseded]` preserves history. | Diagrams 016, 017. |
| 49 | **Memory D5b — extraction prompt enforces redlines.** Explicit "DO NOT extract" block in the Claude prompt: no emotional state, no spending, no perceived vulnerabilities, no pressure points. Plus a deterministic post-extraction validator with banlist (`lonely · vulnerable · gullible · willing to pay`...). Safety in depth. | Diagram 016. |
| 50 | **Memory D5c — Validator triggers: 30min interval + on every incoming message + manual.** Deterministic regex scan over recent N=20 messages of `chat.jsonl`. Marks confirmations, queues contradictions to HIL, ages stale facts (no mention in 30d). Optional Claude pass on manual trigger. | Diagram 017. |
| 51 | **Memory D5d — fact conflict resolution policy.** stated/stated → operator HIL; stated/inferred → drop new; inferred/stated → replace; inferred/inferred → newer supersedes; any/low → drop new. | Diagram 016. |
| 52 | **Memory D6 — cold summarizer schedule = hybrid daily + 50-msg threshold + manual.** Per user. Two-section file format (`<!-- BEGIN AUTO -->...<!-- END AUTO -->` and `<!-- BEGIN OPERATOR -->...<!-- END OPERATOR -->`). Summarizer only rewrites AUTO block; never touches OPERATOR block. | Diagram 018. |
| 53 | **Cadence refinement (cross-component):** Validator → 30min interval (was 1h). Trainer fallback → 30min (was hourly). Cold summarizer stays daily/50-msg (Claude call cost). Extractor stays per-msg (already responsive). | Operator request. |
| 54 | **Memory D7 — manual merge.** 13-step algorithm: operator confirms in dashboard → queue+flock → merge facts/likes/dislikes/boundaries/dont_do/do_more/timeline/trace_log/validator_log → update identity_map (atomic rename + SQLite cache) → update identities.json → move loser to `people/_merged/<loser>_into_<survivor>_<ts>/` → log to `merges.jsonl` → release locks. 7-day undo window via the `_merged/` archive. | Diagram 019. |
| 55 | **Memory D7 amendment — auto-resolve toggle for safe conflicts.** Three levels: Strict (never) / Default (normalization-equality + subset/superset) / Aggressive (+ abbreviations + stated-supersedes-inferred-with-same-semantic). Every auto-resolution logged to `merges.jsonl` with `auto_resolved: true` and the rule that matched. | Operator request. |
| 56 | **Memory D8 — schema versioning.** Each file has a header (`<!-- facts.md schema v2 -->` / `// schema v1`). On load: detect mismatch → run forward-only migration → write back. Migrations at `@personae/memory/src/migrations/migrate_<from>_to_<to>.ts`. `schema_migrations` SQLite table tracks runs. | Locked inline. |
| 57 | **Memory D9 — recovery / repair.** Startup `verifyConsistency()` checks identity_map ↔ SQLite cache drift, identity_map ↔ people folders, schema versions. Auto-fixes safe issues (rebuild cache from disk), surfaces unsafe ones (orphaned folders) to operator. Never auto-deletes. CLI `personae repair --verbose` for manual run. | Locked inline. |

### Generation sub-spec (decisions during brainstorm)

| # | Decision | Notes |
|---|---|---|
| 58 | **Generation D1 — structured output via tool use.** Define tool (e.g. `submit_reply`) with JSON schema; force via `tool_choice`. Reusable across all 4+ structured calls (reply, caption, distillSummary, distillLessons). Schema-enforced at API level. | Diagram pending. |
| 59 | **Generation D2 — prompt caching with cached prefix + dynamic suffix.** System message is split: cached portion (identity, backstory, voice_rules, forbidden_topics, task, tools) + dynamic portion (person_context). User message holds chat history + new message. ~40-60% input token savings on cache hits. Build-id appended to cached portion to force invalidation when persona/voice/flux change. | Diagram pending. |
| 60 | **Generation D3 — voice rules enforcer.** YAML frontmatter in `voice.md` defines 6 rule categories: casing, punctuation, emoji limits, banned phrases, catchphrase frequency caps, length. Deterministic regex/count enforcement post-generation. First fail → regenerate with violations in re-prompt. Second fail → escalate to HIL queue with `voice_rule_fail: true`. Catchphrase counter increments only after successful send. SQLite `catchphrase_usage(avatar_id, date, phrase, count)` table. | Diagram pending. |
| 61 | **Generation D4 — recording adapter pattern, scenario-based.** Three modes via env: `replay` (CI default), `record` (dev machine), `live` (production). Fixtures at `tests/__fixtures__/<adapter>/<scenario>.json`. Test author names each scenario; calls without scenario throw in test mode. Sanitization on record strips API keys; pre-commit lint rejects `sk-` patterns. | Diagram pending. |
| 62 | **Generation pivot — Claude calls via Claude Agent SDK, not Anthropic API key.** v1 hard-requires Claude Code to be installed + authenticated on the operator's machine. Adapter becomes `claude-code-adapter` wrapping `@anthropic-ai/claude-code`. No Anthropic API key in `config.json`. Onboarding wizard verifies Claude Code presence + auth. ElevenLabs and Replicate / fal still use API keys (separate services). | Major pivot — saves operator from API key handling. Cost tracking now only EL + Replicate. |
| 63 | **Generation D5 — error handling: classified by category.** Transient (timeout / 429 / 5xx) → exponential backoff with jitter, 3 attempts. Content-policy refusal → no retry, surface to HIL with reason. Schema violation → retry once with stricter prompt, then HIL. Auth → pause avatar + dashboard alert + no retry until operator fixes. Code bug → crash loud + audit_log + alert. Per-adapter concurrency cap (Claude=5 / EL=3 / Replicate=2 default), operator-tunable. | Content-policy row mostly defensive given SFW-only scope. |
| 64 | **Orchestrator architecture — Hybrid (TypeScript core + Claude Advisor).** Deterministic loop in TS: cron tick, action claim, HIL gate, retry, recovery, persistence. Claude Code (via Agent SDK) callable as a one-shot Advisor for fuzzy decisions: proactive-reach-out, fact-conflict-resolution, pattern-recognition-from-operator-edits. v2 adds persona-drift detection. Advisor calls are bounded (one-shot, not persistent session) — predictable cost, every call audit-logged with input/output. Pure-Claude-Code-as-orchestrator (option B) deferred indefinitely. | Resolves user's "we can have Claude Code session managing everything" pitch. Advisor lives as method on `@personae/generation` Generator interface; called by Orchestrator. |

---

## Open decisions / questions

| Open | Working assumption | Pending |
|---|---|---|
| Tool name | `personae` | User to confirm or rename |
| Backend port | `7878` (avoids 3000/8080 collisions) | User to confirm |
| Folder name `users/` vs `brain/` | `users/` (clearer) | User to confirm |
| Avatar wizard UI mockups | 6 steps as described in Section 3 | Defer — UI design happens during build |
| Dashboard mockup | Per Section 3 ASCII | Defer — UI design happens during build |
| ~~Build phases (week-by-week)~~ | **Superseded.** With parallel subagent execution, the unit of work is a subsystem spec, not a week. Roadmap diagram (006) kept for historical reference. New plan = parent spec + 7 parallelizable sub-specs. | — |
| Sub-spec depth required | Each sub-spec must be deep enough that a subagent can implement without further clarification. Includes: every internal flow drawn end-to-end, public API as TS signatures, on-disk/in-DB state shape, adapter contracts, edge cases, retries, tests. | Drilling in next session |
| ~~MVP success criterion (IG-based)~~ | **Superseded by playground pivot.** Original criterion was "1 avatar on IG for 7 days." With v1 = playground only, new criterion below. | — |
| MVP success criterion (v1, playground) | "Operator can create a persona, run it against ≥3 simulated users in the playground across all 3 modes (DM/Thread/Email) for ≥100 messages without off-character output, with all facts/likes/dislikes/boundaries auto-extracted to the right people/&lt;id&gt;/ records, and the audit log showing every step with cost + latency." | Lock during parent-spec sign-off |

---

## Diagrams

Visual artifacts produced during brainstorming. Each is a self-contained HTML file with an embedded SVG and explanation. Open in any browser.

| # | File | Topic | Status |
|---|---|---|---|
| 001 | [identity-model.html](diagrams/001-identity-model.html) | Cross-platform user identity (person-first hybrid model) | Approved |
| 002 | [inbound-dm-flow.html](diagrams/002-inbound-dm-flow.html) | 12-step inbound DM pipeline | Approved |
| 003 | [outbound-post-flow.html](diagrams/003-outbound-post-flow.html) | 9-step outbound scheduled-post pipeline | Approved |
| 004 | [scheduler-runtime.html](diagrams/004-scheduler-runtime.html) | Scheduler runtime model (in-process, SQLite-durable) | Approved |
| 005 | [architecture-overview.html](diagrams/005-architecture-overview.html) | 5-layer architecture, 6 subsystem packages, dependency rules | Approved |
| 006 | [build-roadmap.html](diagrams/006-build-roadmap.html) | 6-week sequential roadmap | **Superseded** by 007 (parallel-subagent model) |
| 007 | [spec-flow-map.html](diagrams/007-spec-flow-map.html) | Spec-dispatch plan (parent + parallelizable sub-specs) | Approved |
| 008 | [playground-pivot.html](diagrams/008-playground-pivot.html) | v1 scope pivot: drop Playwright IG, add Playground | Approved |
| 009 | [playground-expanded.html](diagrams/009-playground-expanded.html) | Playground: 3 user sources × 3 platform modes | Approved |
| 010 | [conventions-and-testing.html](diagrams/010-conventions-and-testing.html) | Dev rules · pre-commit pipeline · 5-layer testing · TDD discipline | Approved |
| 011 | [learning-loop.html](diagrams/011-learning-loop.html) | Operator-feedback learning loop · checker · trainer · per-user `dont_do.md` · self-improvement via prompt context | Approved |
| 012 | [memory-source-of-truth.html](diagrams/012-memory-source-of-truth.html) | Memory sub-spec D1: files canonical, SQLite cache | Approved |
| 013 | [memory-concurrency.html](diagrams/013-memory-concurrency.html) | Memory sub-spec D2: queue + flock hybrid for write coordination | Approved |
| 014 | [memory-identity-map.html](diagrams/014-memory-identity-map.html) | Memory sub-spec D3: identity_map jsonl on disk + SQLite cache | Approved |
| 015 | [memory-context-bundle.html](diagrams/015-memory-context-bundle.html) | Memory sub-spec D4: fixed window + reactivation rule for Claude prompt | Approved |
| 016 | [memory-fact-extraction.html](diagrams/016-memory-fact-extraction.html) | Memory sub-spec D5: structured markdown facts + redline-enforcing extraction prompt | Approved |
| 017 | [memory-fact-provenance-validator.html](diagrams/017-memory-fact-provenance-validator.html) | Memory sub-spec D5 amendment: enriched provenance + Validator (30min interval + on-msg + manual) | Approved |
| 018 | [memory-cold-summarizer.html](diagrams/018-memory-cold-summarizer.html) | Memory sub-spec D6: hybrid daily/50-msg schedule + two-section AUTO/OPERATOR preservation | Approved |
| 019 | [memory-manual-merge.html](diagrams/019-memory-manual-merge.html) | Memory sub-spec D7: 13-step merge + 7-day undo + auto-resolve toggle | Approved |
| 020 | [generation-structured-output.html](diagrams/020-generation-structured-output.html) | Generation D1: tool-use API for schema-enforced structured output | Approved |
| 021 | [generation-prompt-template.html](diagrams/021-generation-prompt-template.html) | Generation D2: cached prefix + dynamic suffix prompt structure | Approved |
| 022 | [generation-voice-rules.html](diagrams/022-generation-voice-rules.html) | Generation D3: 6 rule categories + YAML frontmatter + retry-then-HIL | Approved |
| 023 | [generation-recording-adapter.html](diagrams/023-generation-recording-adapter.html) | Generation D4: scenario-based fixture recording for offline CI | Approved |
| 024 | [generation-error-handling.html](diagrams/024-generation-error-handling.html) | Generation D5: error categories + retry/backoff + concurrency cap | Approved |

---

## Hard redlines (will not be crossed regardless of feature requests)

These are the lines that distinguish this tool from the OnlyFans-fraud playbook in the source blog. Any feature request that crosses one of these gets refused:

1. **Disclosure cannot be disabled.** No flag, no "trust mode," no per-avatar override. Bio prefix + caption hashtag in v1; full disclosure layer in v2.
2. **No money / spend tracking per user.** No `lifetime_spend`, `tip_amount`, `revenue_per_fan`, or any field that implies extraction tracking.
3. **No vulnerability mapping.** `boundaries.md` is for *respecting* boundaries the user has stated. It is not a "where they can be pressed" map. Fact extractor's prompt explicitly excludes perceived vulnerabilities.
4. **No nickname or behavior gating on monetary actions.** Catchphrases ("babe", "daddy") are voice rules, not gated rewards.
5. **No "pretend not to be AI" affordance.** If asked "are you AI," the avatar must answer honestly. There will not be a "deflect" mode.
6. **Operator-confirmed identity merges only.** No silent auto-merging across platforms — incorrect merges corrupt persistent identity. Always asks the operator.

---

## How this doc gets maintained

After each brainstorm session that produces a new decision:

1. Append the decision to the appropriate table above.
2. If a previous decision is overturned, strike through the old one and add a "superseded by #N" note.
3. If a new diagram is produced, copy it to `docs/diagrams/` and add a row.
4. Move closed items out of "Open decisions / questions."
5. Commit with a message like `brainstorm: lock decision #N — <topic>`.
