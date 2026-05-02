---
title: Personae — Development Conventions
date: 2026-05-03
status: Active (enforced via pre-commit hook)
---

# Development Conventions

Rules every package in the workspace must follow. Enforced via pre-commit hook so violations cannot land on `main`.

## Rule 1 — File header

Every TypeScript / TSX / Markdown content file must have a 2-line description at the top.

**Format:**

```ts
// <relative path from package root>
// <one-sentence description: what this file does, and the role it plays>
```

**Example:**

```ts
// src/repo.ts
// CRUD repo for persona.md / voice.md / flux.md. Single source of truth for avatar config on disk.
```

**Why:** A reader (human or subagent) can drop into any file and know within 5 seconds what it's about and whether they're in the right place. The path-line catches when files have been moved without updating internal references.

**Enforcement:** custom check `scripts/lint-file-headers.ts` run via pre-commit. Skipped for: `*.test.ts` (tests are described by their `describe()`), `*.config.ts`, `*.d.ts`, generated files, `.gitignore`, `package.json`, etc. Allowlist explicit.

## Rule 2 — Every folder has a `context.md`

Every folder in the repo (except those listed under §Exceptions) must contain a `context.md` file describing what's in the folder. Two templates: **minimal** (most folders) and **feature** (Rule 3, below).

### Minimal template (most folders)

```markdown
# <folder name>

<one-paragraph description of what's in this folder and its role>

## Contents
- `<file or subfolder>` — <one-line description>
- `<file or subfolder>` — <one-line description>
```

### Exceptions (folders that don't need context.md)

- `node_modules/` (always)
- `dist/`, `build/`, `out/`, `.vite/` (build output)
- `coverage/`, `.nyc_output/` (test artifacts)
- `.git/`, `.husky/`, `.vscode/`, `.idea/` (tooling)
- `.superpowers/` (brainstorm session files)

The exception list is hardcoded in `scripts/lint-folder-context.ts`.

## Rule 3 — Feature folders have a richer `context.md`

A **feature folder** is any folder that owns a domain concern. Concretely:

- Every package root: `packages/<name>/`
- Every direct subfolder of a package's `src/` that represents a feature (not a utility): e.g. `packages/orchestrator/src/scheduler/`, `packages/memory/src/identity/`, `packages/playground/src/sources/`

Feature folders use this richer template:

```markdown
# <feature name>

> One-line tagline.

## Purpose
What this feature is for. Why it exists.

## Public API
What it exports. What other code can call. Reference the TypeScript signature(s).

## Internal flows
Key sequences inside this feature. Bullet list, link to a diagram if the flow is large.

## Dependencies
- **Imports:** what other packages / modules this depends on
- **Used by:** what depends on this (back-references)

## Relations
How this feature interacts with adjacent features. What state it owns vs. shares vs. reads.

## Tests
Where tests live (`tests/`, `__tests__/`, etc.) and what coverage looks like.
```

The richer context.md is the **single source of truth** for understanding a feature without reading its source. New contributors and subagents read this first.

## Rule 4 — Tests live next to code or in a sibling `tests/` folder

Two acceptable layouts; pick one per package and stick with it:

- **Co-located:** `src/repo.ts` and `src/repo.test.ts` next to each other.
- **Sibling:** `src/repo.ts` and `tests/repo.test.ts` in mirrored layout.

Co-located preferred for small features. Sibling preferred for larger packages (cleaner src tree).

## Rule 5 — Public exports go through one `index.ts` per package

Every package's `src/index.ts` is the only public surface. External packages import from `@personae/<name>`, never from `@personae/<name>/src/internal/foo`. Internal-only modules are not re-exported.

This makes the contract from the parent design (§5.4) literal — the public API is exactly what `index.ts` exports.

## Rule 6 — One concept per file

A file owns one exported concept (a class, an interface, a function, or a tightly-related group). When a file would need a second top-level export that isn't a helper of the first, split into two files.

Helps with:
- File header descriptions (one file = one concept = a clear description)
- Test isolation
- Code review ergonomics

## Pre-commit pipeline (what runs and in what order)

```
git commit
    │
    ▼
[husky pre-commit hook]
    │
    ├─ 1. lint-staged       — runs only on staged files
    │      ├─ prettier      — auto-format (TS/TSX/MD/JSON/YAML)
    │      └─ oxlint --fix  — auto-fix lint violations
    │
    ├─ 2. oxlint (full)     — strict mode, no auto-fix, fails on remaining warnings
    │
    ├─ 3. tsc --noEmit      — typecheck affected packages only
    │
    ├─ 4. lint-file-headers — Rule 1 enforcement (custom script)
    │
    ├─ 5. lint-folder-context — Rule 2 + 3 enforcement (custom script)
    │
    └─ 6. vitest related --run — run tests for any package whose files changed
```

Total target time on a typical 5-file commit: **under 8 seconds**. Long-running checks (full test suite, security scans) run in CI on push, not pre-commit.

### Tools

| Concern | Tool |
|---|---|
| Git hooks | husky |
| Run-on-staged | lint-staged |
| Lint | oxlint (Rust-fast, ESLint-compatible config) |
| Format | prettier |
| Typecheck | tsc --noEmit |
| Tests | vitest |
| Custom rule 1+2+3 | scripts/lint-file-headers.ts + scripts/lint-folder-context.ts |
| TDD workflow | superpowers:test-driven-development skill |

### oxlint configuration target

Strict by default. Notable rules on:
- `@typescript-eslint/no-explicit-any` (no `any`)
- `@typescript-eslint/explicit-function-return-type` (return types required on exports)
- `@typescript-eslint/no-floating-promises` (must `await` or `void` every promise)
- `import/no-cycle` (no circular imports — protects the layer rule)
- `@typescript-eslint/no-unused-vars` (no dead code)

The full config goes in `oxlintrc.json` at workspace root. Per-package overrides allowed but discouraged.

## What changes if we ever add ESLint

oxlint is a strict subset of ESLint rules today (~90% coverage). If we ever need a rule oxlint doesn't support, we add ESLint as a second pass after oxlint. We do not migrate to ESLint as primary — oxlint's speed advantage compounds across thousands of pre-commit runs.

## TDD as a hard convention

For every sub-spec implementation:

1. Subagent reads the sub-spec, identifies behaviors to test
2. Writes failing tests for each behavior
3. Implements until tests pass
4. Refactors with tests as safety net

The `superpowers:test-driven-development` skill enforces this pattern. Every implementation plan (`writing-plans` output) lists test-first steps explicitly.

See `docs/TESTING.md` for layered testing strategy (unit / integration / end-to-end / golden / cost-replay).
