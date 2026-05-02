---
title: Personae — Testing Strategy
date: 2026-05-03
status: Active
---

# Testing Strategy

Test discipline is non-negotiable. Every sub-spec implementation follows TDD. Every layer below has explicit coverage targets. Tests run pre-commit on changed files and full-suite in CI.

## Test layers

| Layer | What it tests | Tool | Where it runs |
|---|---|---|---|
| **Unit** | Pure functions, single-class methods, validators, formatters | vitest | pre-commit + CI |
| **Integration** | Two or more subsystems wired together with adapters faked | vitest | pre-commit + CI |
| **End-to-end** | Full app — frontend → API → orchestrator → playground | vitest browser mode (or Playwright if needed) | CI only |
| **Golden** | Claude prompt outputs, voice rules outputs, fact extraction (fixture-based) | vitest with snapshot | pre-commit + CI |
| **Cost-replay** | Claude/EL/Replicate calls with recorded fixtures (no live network in CI) | recording adapter + vitest | CI |

## Coverage targets

| Surface | Target |
|---|---|
| Domain packages (`@personae/persona`, `memory`, `generation`, `disclosure`, `orchestrator`, `playground`) | **90% lines, 85% branches** |
| API layer (Hono routes) | 80% lines |
| Adapters | 70% lines (most surface is thin SDK wrapping) |
| Frontend components | smoke + key interactive flows; no line target |

Coverage is measured per package, not globally. A package below target blocks PR merge.

## Recording adapter pattern

External APIs (Anthropic, ElevenLabs, Replicate) are expensive and non-deterministic. Tests must run offline and reproducibly.

**Pattern:**

1. Each adapter (`anthropic-adapter`, `elevenlabs-adapter`, `replicate-adapter`) wraps the live SDK behind an interface.
2. Each adapter ships with a **recording mode** and a **replay mode**:
   - Recording mode: live call → save request+response to `tests/__fixtures__/<adapter>/<scenario>.json`
   - Replay mode: load fixture, return without network
3. CI always runs in replay mode. Local devs can run in recording mode against their own keys, then commit the fixture.
4. Fixtures are versioned; when prompts change, fixtures regenerate via a single `pnpm record` command.

This is how we get expensive-API testing without spending real money on every CI run.

## What every sub-spec must specify (testing section)

Every sub-spec includes a **Tests** section listing:

1. **Unit tests** — every public-API function gets at least one happy-path + one edge-case test
2. **Integration tests** — every flow described in the sub-spec gets an integration test that exercises the flow end-to-end through the subsystem (with adapters faked)
3. **Golden tests** — for any code that produces text/markdown output (prompts, summaries, captions), a golden fixture comparison
4. **Edge cases** — explicit list: empty inputs, malformed inputs, concurrency, partial failures
5. **Performance** — for hot paths only (scheduler tick, identity lookup); set a wall-clock budget

Sub-spec template includes these as required headers.

## TDD workflow per sub-spec

The implementation plan (`writing-plans` output) breaks each sub-spec into TDD-shaped steps:

```
Step 1 — Tests for <behavior A>
  - Write failing tests (vitest)
  - Run, confirm red
Step 2 — Implement <behavior A>
  - Minimal code to pass step 1's tests
  - Run, confirm green
Step 3 — Refactor <behavior A>
  - Cleanup, extract, rename
  - Run tests, still green
Step 4 — Tests for <behavior B>
  ... (repeat)
```

The `superpowers:test-driven-development` and `superpowers:executing-plans` skills enforce this pattern at execution time.

## Subsystem-specific test concerns

### Persona Studio
- Schema validation tests against malformed `persona.md` inputs
- Round-trip tests: write avatar → read avatar → assert deep equality
- Template rendering tests (default starter content fills correctly)

### Memory Store
- Identity resolution tests (existing person, new person, merged person)
- Concurrent append safety: 100 parallel `appendMessage` calls → no lost data
- Fact extraction golden tests (input message → expected `FactDelta`)
- Cold summarizer tests (chat.jsonl → likes.md/dislikes.md/timeline.md updates)

### Generation Layer
- Voice rules enforcer: 50+ unit tests covering every regex/count rule
- Generation golden tests with recorded Claude responses
- Cost calculation tests (token counts → cost_usd)
- Failure handling: API timeout, rate limit, content policy refusal

### Orchestrator
- Scheduler tick tests with in-memory SQLite (claim semantics, atomic state transitions)
- Recovery test: kill mid-action → restart → verify orphaned claim re-pendings
- HIL gate tests: queue / approve / edit / skip flow
- Kill switch tests: pause-avatar mid-action → graceful stop
- Retry / backoff tests with simulated transient failures

### Disclosure
- Trivial in v1: bio prefix idempotency (apply twice = same result), caption hashtag append
- Property-based tests (random captions → always end with `#AIgenerated`)

### Playground
- Three-source tests: hand-built / from-brain / paste-import all produce equivalent test-user records
- Three-mode tests: DM / Thread / Email each route through the right generation prompt
- Session reset test: state cleared, brain unaffected
- Time-jump test: simulated 30-day gap → state aged correctly

## Pre-commit vs CI testing

| Check | Pre-commit (staged-only) | CI (full suite, on push) |
|---|---|---|
| oxlint | ✓ | ✓ |
| typecheck (changed) | ✓ | — |
| typecheck (full workspace) | — | ✓ |
| Unit + integration tests for affected packages | ✓ | — |
| Full unit + integration suite | — | ✓ |
| Golden / replay tests | ✓ (changed files) | ✓ (full) |
| End-to-end | — | ✓ |
| Coverage report | — | ✓ |

Pre-commit budget: **under 8 seconds** for a 5-file commit. CI budget: under 5 minutes.

## When tests block deployment

There is no automated deployment in v1 (local installable tool, no continuous deploy). The CI gate exists to keep `main` releasable.

CI must be green for:
- Any merge to `main`
- Any tag/release
