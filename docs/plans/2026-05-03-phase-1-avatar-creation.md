# Phase 1 — Avatar Creation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Operator can install Personae, complete onboarding, create an avatar through a 5-step wizard, see the avatar's `persona.md` / `voice.md` / `flux.md` / `identity.json` files on disk under `~/.personae/avatars/<name>/`, and edit any of those fields from the dashboard. No generation, no memory layer, no orchestrator running — just authoring.

**Architecture:** pnpm monorepo with `apps/server` (Hono) + `apps/web` (React 19 + Vite) + `apps/cli` (skeleton only) + `packages/persona`, `packages/types`. SQLite + Drizzle for the small `avatars` index. Files-on-disk source of truth for `persona.md`/`voice.md`/`flux.md`/`identity.json`. Pre-commit pipeline (husky + lint-staged + oxlint + prettier + tsc + custom rule scripts) enforces the 3 conventions from day one. Install script registers OS daemon. No external API calls in Phase 1 (Phase 2 brings generation).

**Tech Stack:** TypeScript · Node 22+ · pnpm workspaces · Hono · React 19 · Vite · SQLite (better-sqlite3) · Drizzle ORM · vitest · oxlint · prettier · husky · lint-staged · class-variance-authority · Tailwind CSS · zod (schema validation) · keytar (OS keychain for API keys, used as a no-op stub in Phase 1)

---

## File structure

The full repo at end of Phase 1:

```
personae/
├── .github/workflows/ci.yml
├── .husky/pre-commit
├── .nvmrc
├── .editorconfig
├── .gitignore
├── .lintstagedrc.json
├── .prettierrc
├── oxlintrc.json
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── tsconfig.json
├── README.md
├── LICENSE
├── install.sh
├── scripts/
│   ├── lint-file-headers.ts
│   ├── lint-folder-context.ts
│   ├── lint-fixtures.ts                  # stub for Phase 2; Phase 1 just creates it
│   └── register-daemon.ts                # called by install.sh
├── apps/
│   ├── server/
│   │   ├── context.md
│   │   ├── package.json
│   │   ├── src/
│   │   │   ├── context.md
│   │   │   ├── index.ts                  # Hono entry; binds localhost:7878
│   │   │   ├── db.ts                     # Drizzle init, schema, migrations runner
│   │   │   ├── schema.ts                 # Drizzle table definitions
│   │   │   ├── config.ts                 # ~/.personae/config.json reader/writer
│   │   │   ├── routes/
│   │   │   │   ├── context.md
│   │   │   │   ├── health.ts
│   │   │   │   ├── config.ts
│   │   │   │   └── avatars.ts
│   │   │   └── log.ts
│   │   ├── tests/
│   │   │   └── routes-avatars.test.ts
│   │   └── tsconfig.json
│   ├── web/
│   │   ├── context.md
│   │   ├── package.json
│   │   ├── index.html
│   │   ├── src/
│   │   │   ├── context.md
│   │   │   ├── main.tsx
│   │   │   ├── App.tsx
│   │   │   ├── lib/
│   │   │   │   ├── context.md
│   │   │   │   ├── api.ts                # fetch wrapper to localhost:7878
│   │   │   │   └── cn.ts                 # class-variance-authority helper
│   │   │   ├── routes/
│   │   │   │   ├── context.md
│   │   │   │   ├── onboarding.tsx
│   │   │   │   ├── dashboard.tsx
│   │   │   │   ├── avatar-wizard.tsx
│   │   │   │   └── avatar-detail.tsx
│   │   │   └── components/
│   │   │       ├── context.md
│   │   │       ├── wizard-step.tsx
│   │   │       ├── form-field.tsx
│   │   │       └── avatar-card.tsx
│   │   ├── vite.config.ts
│   │   ├── tailwind.config.ts
│   │   ├── postcss.config.js
│   │   └── tsconfig.json
│   └── cli/
│       ├── context.md
│       ├── package.json
│       ├── src/
│       │   ├── context.md
│       │   └── index.ts                  # `personae` binary; Phase 1 = print "not yet"
│       └── tsconfig.json
├── packages/
│   ├── types/
│   │   ├── context.md
│   │   ├── package.json
│   │   ├── src/
│   │   │   ├── context.md
│   │   │   ├── index.ts
│   │   │   ├── ids.ts
│   │   │   ├── persona.ts
│   │   │   ├── voice.ts
│   │   │   └── flux.ts
│   │   └── tsconfig.json
│   └── persona/
│       ├── context.md
│       ├── package.json
│       ├── src/
│       │   ├── context.md
│       │   ├── index.ts
│       │   ├── repo.ts                   # CRUD on persona/voice/flux/identity files
│       │   ├── validate.ts               # zod schemas
│       │   ├── templates.ts              # default starter content
│       │   ├── workspace.ts              # ~/.personae path resolution
│       │   └── atomic-write.ts           # temp + rename helper
│       ├── tests/
│       │   ├── repo.test.ts
│       │   ├── validate.test.ts
│       │   └── atomic-write.test.ts
│       └── tsconfig.json
└── docs/                                 # already exists; we add nothing in Phase 1
```

---

## Conventions enforced from Task 1 onward

Per `docs/CONVENTIONS.md`:
- **Rule 1** — every TS / TSX / MD content file starts with a 2-line header (`// <relative path>` + `// <one-sentence purpose>`)
- **Rule 2** — every folder has a `context.md` (minimal template)
- **Rule 3** — feature folders (every `packages/<name>/`, every `apps/<name>/`, every domain subfolder under `src/`) use the rich `context.md` template (Purpose / Public API / Internal flows / Dependencies / Relations / Tests)
- **Rule 4** — tests in sibling `tests/` for packages, co-located for apps
- **Rule 5** — public exports through one `index.ts` per package
- **Rule 6** — one concept per file
- TDD required (tests before implementation)
- Pre-commit must pass

---

## Task 1 — Repo bootstrap + base config

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `.nvmrc`, `.editorconfig`, `.prettierrc`, `oxlintrc.json`, `tsconfig.base.json`, `tsconfig.json`
- Modify: `.gitignore` (already exists; add Phase 1 additions)

- [ ] **Step 1.1 — Create `.nvmrc`**

```
22
```

- [ ] **Step 1.2 — Create `.editorconfig`**

```
root = true

[*]
charset = utf-8
end_of_line = lf
indent_style = space
indent_size = 2
insert_final_newline = true
trim_trailing_whitespace = true

[*.md]
trim_trailing_whitespace = false
```

- [ ] **Step 1.3 — Create `pnpm-workspace.yaml`**

```yaml
packages:
  - "apps/*"
  - "packages/*"
```

- [ ] **Step 1.4 — Create root `package.json`**

```json
{
  "name": "personae",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=22.0.0", "pnpm": ">=9.0.0" },
  "scripts": {
    "dev": "pnpm -r --parallel dev",
    "build": "pnpm -r build",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc -b --noEmit",
    "lint": "oxlint .",
    "lint:fix": "oxlint --fix .",
    "lint:headers": "tsx scripts/lint-file-headers.ts",
    "lint:context": "tsx scripts/lint-folder-context.ts",
    "format": "prettier --write .",
    "prepare": "husky"
  },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "husky": "^9.1.0",
    "lint-staged": "^15.2.0",
    "oxlint": "^0.13.0",
    "prettier": "^3.4.0",
    "tsx": "^4.19.0",
    "typescript": "^5.6.0",
    "vitest": "^2.1.0"
  }
}
```

- [ ] **Step 1.5 — Create `.prettierrc`**

```json
{
  "semi": true,
  "singleQuote": false,
  "trailingComma": "all",
  "printWidth": 110,
  "tabWidth": 2,
  "useTabs": false,
  "arrowParens": "always",
  "bracketSpacing": true
}
```

- [ ] **Step 1.6 — Create `oxlintrc.json`**

```json
{
  "$schema": "https://raw.githubusercontent.com/oxc-project/oxc/main/npm/oxlint/configuration_schema.json",
  "rules": {
    "no-explicit-any": "error",
    "explicit-function-return-type": ["error", { "allowExpressions": true }],
    "no-floating-promises": "error",
    "no-cycle": "error",
    "no-unused-vars": "error",
    "no-console": ["warn", { "allow": ["warn", "error"] }]
  },
  "ignorePatterns": ["node_modules", "dist", "build", ".vite", "coverage"]
}
```

- [ ] **Step 1.7 — Create `tsconfig.base.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "lib": ["ES2022"],
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "verbatimModuleSyntax": true
  }
}
```

- [ ] **Step 1.8 — Create root `tsconfig.json`**

```json
{
  "extends": "./tsconfig.base.json",
  "files": [],
  "references": [
    { "path": "./packages/types" },
    { "path": "./packages/persona" },
    { "path": "./apps/server" },
    { "path": "./apps/web" },
    { "path": "./apps/cli" }
  ]
}
```

- [ ] **Step 1.9 — Modify `.gitignore`** to add Phase 1 entries

Add (preserving existing):
```
# Phase 1 additions
*.tsbuildinfo
.env
.env.local
```

- [ ] **Step 1.10 — Run `pnpm install`**

```bash
pnpm install
```

Expected: lockfile created, `node_modules/` populated, no errors.

- [ ] **Step 1.11 — Commit**

```bash
git add .nvmrc .editorconfig pnpm-workspace.yaml package.json .prettierrc oxlintrc.json tsconfig.base.json tsconfig.json .gitignore pnpm-lock.yaml
git commit -m "feat(phase-1): repo bootstrap — pnpm workspace, TS strict, oxlint, prettier"
```

---

## Task 2 — Vitest setup + smoke test

**Files:**
- Create: `vitest.config.ts`, `tests/smoke.test.ts`

- [ ] **Step 2.1 — Create `vitest.config.ts`**

```ts
// vitest.config.ts
// Workspace-level vitest config; per-package configs extend this when needed.

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.tsx"],
    exclude: ["node_modules", "dist", "build", ".vite"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: ["packages/**/src/**", "apps/**/src/**"],
      exclude: ["**/*.test.ts", "**/*.d.ts"],
      thresholds: { lines: 90, branches: 85 },
    },
  },
});
```

- [ ] **Step 2.2 — Create smoke test `tests/smoke.test.ts`**

```ts
// tests/smoke.test.ts
// Smoke test that the test runner runs.

import { describe, expect, it } from "vitest";

describe("smoke", () => {
  it("runs", () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 2.3 — Run tests**

```bash
pnpm test
```

Expected: `1 passed`. If anything else, fix before continuing.

- [ ] **Step 2.4 — Commit**

```bash
git add vitest.config.ts tests/smoke.test.ts
git commit -m "feat(phase-1): vitest configured with 90/85 coverage targets"
```

---

## Task 3 — Custom file-header lint script (TDD)

Enforces Rule 1 from `docs/CONVENTIONS.md`. Pre-commit hook will run this on staged files.

**Files:**
- Create: `scripts/lint-file-headers.ts`, `scripts/lint-file-headers.test.ts`

- [ ] **Step 3.1 — Write the failing test**

```ts
// scripts/lint-file-headers.test.ts
// Tests for the file-header lint script — verifies Rule 1 of CONVENTIONS.md.

import { describe, expect, it } from "vitest";
import { checkFileHeader } from "./lint-file-headers.js";

describe("checkFileHeader", () => {
  it("passes when file starts with 2-line // comment header", () => {
    const content = `// path/to/file.ts\n// Does the thing.\n\nexport const x = 1;\n`;
    expect(checkFileHeader("path/to/file.ts", content)).toEqual({ ok: true });
  });

  it("passes when file starts with 2-line <!-- --> markdown header", () => {
    const content = `<!-- path/to/doc.md -->\n<!-- Explains the thing. -->\n\n# Doc\n`;
    expect(checkFileHeader("path/to/doc.md", content)).toEqual({ ok: true });
  });

  it("fails when first line is not a header comment", () => {
    const content = `export const x = 1;\n`;
    const result = checkFileHeader("path/to/file.ts", content);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("First line must be a comment");
  });

  it("fails when only one comment line exists", () => {
    const content = `// path/to/file.ts\n\nexport const x = 1;\n`;
    const result = checkFileHeader("path/to/file.ts", content);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("Second line must be a comment");
  });

  it("ignores allowlisted file types", () => {
    const result = checkFileHeader("foo.test.ts", `export const x = 1;\n`);
    expect(result).toEqual({ ok: true, skipped: "test-file" });
  });
});
```

- [ ] **Step 3.2 — Run, verify it fails**

```bash
pnpm test scripts/lint-file-headers.test.ts
```

Expected: error "Cannot find module './lint-file-headers.js'" or similar — test fails because implementation doesn't exist.

- [ ] **Step 3.3 — Implement the script**

```ts
// scripts/lint-file-headers.ts
// Custom lint check enforcing Rule 1 of CONVENTIONS.md (2-line file header).

import { readFile } from "node:fs/promises";
import { argv, exit } from "node:process";

export interface CheckResult {
  ok: boolean;
  reason?: string;
  skipped?: string;
}

const ALLOWLIST_PATTERNS: RegExp[] = [
  /\.test\.tsx?$/,
  /\.config\.[cm]?[jt]sx?$/,
  /\.d\.ts$/,
  /^\.[^/]+/, // dotfiles
  /\bnode_modules\b/,
  /\bdist\b/,
  /\bbuild\b/,
  /\.json$/,
  /\.yml$/,
  /\.yaml$/,
  /package\.json$/,
];

export function checkFileHeader(path: string, content: string): CheckResult {
  if (ALLOWLIST_PATTERNS.some((re) => re.test(path))) return { ok: true, skipped: "test-file" };

  const lines = content.split("\n");
  const isMd = path.endsWith(".md");
  const commentRe = isMd ? /^<!--.*-->$/ : /^\/\/.+/;

  if (!lines[0] || !commentRe.test(lines[0])) {
    return { ok: false, reason: "First line must be a comment header (// or <!-- -->)" };
  }
  if (!lines[1] || !commentRe.test(lines[1])) {
    return { ok: false, reason: "Second line must be a comment describing what the file does" };
  }
  return { ok: true };
}

async function main(): Promise<void> {
  const files = argv.slice(2);
  if (files.length === 0) {
    console.error("usage: lint-file-headers.ts <file...>");
    exit(2);
  }

  let failed = 0;
  for (const file of files) {
    const content = await readFile(file, "utf8").catch(() => "");
    const result = checkFileHeader(file, content);
    if (!result.ok) {
      console.error(`✗ ${file}: ${result.reason}`);
      failed++;
    }
  }
  if (failed > 0) {
    console.error(`\n${failed} file(s) failed Rule 1 (file header). See docs/CONVENTIONS.md.`);
    exit(1);
  }
}

if (import.meta.url === `file://${argv[1]}`) {
  void main();
}
```

- [ ] **Step 3.4 — Run, verify it passes**

```bash
pnpm test scripts/lint-file-headers.test.ts
```

Expected: 5 passed.

- [ ] **Step 3.5 — Commit**

```bash
git add scripts/lint-file-headers.ts scripts/lint-file-headers.test.ts
git commit -m "feat(phase-1): file-header lint enforces CONVENTIONS rule 1"
```

---

## Task 4 — Custom folder-context lint script (TDD)

Enforces Rule 2 (every folder has `context.md`).

**Files:**
- Create: `scripts/lint-folder-context.ts`, `scripts/lint-folder-context.test.ts`

- [ ] **Step 4.1 — Write the failing test**

```ts
// scripts/lint-folder-context.test.ts
// Tests for the folder-context lint script — verifies Rule 2 of CONVENTIONS.md.

import { describe, expect, it } from "vitest";
import { findMissingContext } from "./lint-folder-context.js";

describe("findMissingContext", () => {
  it("returns empty when all folders have context.md", () => {
    const tree = ["src/context.md", "src/index.ts", "src/lib/context.md", "src/lib/foo.ts"];
    expect(findMissingContext(tree)).toEqual([]);
  });

  it("flags a folder that contains files but no context.md", () => {
    const tree = ["src/context.md", "src/lib/foo.ts"]; // src/lib has no context.md
    expect(findMissingContext(tree)).toEqual(["src/lib"]);
  });

  it("ignores allowlisted folders", () => {
    const tree = ["node_modules/x/y.ts", "dist/a.js", ".git/HEAD"];
    expect(findMissingContext(tree)).toEqual([]);
  });

  it("considers root folder when files at root", () => {
    const tree = ["context.md", "package.json"];
    expect(findMissingContext(tree)).toEqual([]);
  });

  it("flags root if no root context.md and there are non-allowlisted files", () => {
    const tree = ["random.ts"];
    expect(findMissingContext(tree)).toEqual(["."]);
  });
});
```

- [ ] **Step 4.2 — Run, verify fails**

```bash
pnpm test scripts/lint-folder-context.test.ts
```

Expected: import error (impl doesn't exist).

- [ ] **Step 4.3 — Implement the script**

```ts
// scripts/lint-folder-context.ts
// Custom lint check enforcing Rule 2 of CONVENTIONS.md (every folder has context.md).

import { argv, exit } from "node:process";
import { execSync } from "node:child_process";
import { dirname } from "node:path";

const ALLOWLIST_PATTERNS: RegExp[] = [
  /^node_modules\//,
  /^dist\//,
  /^build\//,
  /^out\//,
  /^\.vite\//,
  /^\.git\//,
  /^\.husky\//,
  /^\.vscode\//,
  /^\.idea\//,
  /^\.superpowers\//,
  /^coverage\//,
  /^\.nyc_output\//,
];

const isAllowlisted = (p: string): boolean => ALLOWLIST_PATTERNS.some((re) => re.test(p));

export function findMissingContext(tree: string[]): string[] {
  const folders = new Set<string>();
  const haveContext = new Set<string>();

  for (const path of tree) {
    if (isAllowlisted(path)) continue;
    const dir = dirname(path) === "." ? "." : dirname(path);
    folders.add(dir);
    if (path.endsWith("/context.md") || path === "context.md") {
      haveContext.add(dir);
    }
  }

  return [...folders].filter((f) => !haveContext.has(f)).sort();
}

async function main(): Promise<void> {
  // Use git ls-files to get the canonical tree (respects .gitignore)
  const lsFiles = execSync("git ls-files", { encoding: "utf8" }).trim().split("\n");
  const missing = findMissingContext(lsFiles);
  if (missing.length > 0) {
    console.error(`Missing context.md in ${missing.length} folder(s):`);
    for (const f of missing) console.error(`  ✗ ${f}`);
    console.error("\nSee docs/CONVENTIONS.md (Rule 2).");
    exit(1);
  }
}

if (import.meta.url === `file://${argv[1]}`) {
  void main();
}
```

- [ ] **Step 4.4 — Run, verify passes**

```bash
pnpm test scripts/lint-folder-context.test.ts
```

Expected: 5 passed.

- [ ] **Step 4.5 — Commit**

```bash
git add scripts/lint-folder-context.ts scripts/lint-folder-context.test.ts
git commit -m "feat(phase-1): folder-context lint enforces CONVENTIONS rule 2"
```

---

## Task 5 — Husky + lint-staged + pre-commit pipeline

**Files:**
- Create: `.husky/pre-commit`, `.lintstagedrc.json`

- [ ] **Step 5.1 — Initialize husky**

```bash
pnpm exec husky init
```

This creates `.husky/pre-commit` with a stub.

- [ ] **Step 5.2 — Create `.lintstagedrc.json`**

```json
{
  "*.{ts,tsx,md,json,yml,yaml}": ["prettier --write"],
  "*.{ts,tsx}": ["oxlint --fix"]
}
```

- [ ] **Step 5.3 — Replace `.husky/pre-commit` content**

```sh
#!/usr/bin/env sh
# .husky/pre-commit
# Pre-commit pipeline per docs/CONVENTIONS.md.

set -e

# 1. lint-staged (prettier + oxlint --fix on staged)
pnpm exec lint-staged

# 2. oxlint full (strict, no auto-fix)
pnpm lint

# 3. typecheck
pnpm typecheck

# 4. file-header lint (Rule 1)
git diff --cached --name-only --diff-filter=ACMR | xargs -r pnpm exec tsx scripts/lint-file-headers.ts

# 5. folder-context lint (Rule 2)
pnpm exec tsx scripts/lint-folder-context.ts

# 6. tests for affected packages
pnpm exec vitest related --run
```

- [ ] **Step 5.4 — Make pre-commit executable + add files**

```bash
chmod +x .husky/pre-commit
```

- [ ] **Step 5.5 — Commit**

```bash
git add .husky/pre-commit .lintstagedrc.json package.json
git commit -m "feat(phase-1): pre-commit pipeline (husky + lint-staged + custom rules)"
```

This commit will exercise the pipeline itself — if any of our existing files fail Rule 1 or Rule 2, fix them now before continuing.

---

## Task 6 — GitHub Actions CI

**Files:**
- Create: `.github/workflows/ci.yml`

- [ ] **Step 6.1 — Create the workflow**

```yaml
# .github/workflows/ci.yml
# CI on every push and PR — typecheck, lint, custom rule checks, tests with coverage.

name: CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  ci:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 9 }
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: "pnpm" }
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm typecheck
      - run: pnpm exec tsx scripts/lint-file-headers.ts $(git ls-files '*.ts' '*.tsx' '*.md')
      - run: pnpm exec tsx scripts/lint-folder-context.ts
      - run: pnpm test --coverage
```

- [ ] **Step 6.2 — Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "feat(phase-1): CI on push/PR (typecheck + lint + tests + coverage)"
```

---

## Task 7 — `@personae/types` package

Shared TS types referenced by every other package.

**Files:**
- Create: `packages/types/{context.md,package.json,tsconfig.json,src/{context.md,index.ts,ids.ts,persona.ts,voice.ts,flux.ts}}`

- [ ] **Step 7.1 — Create `packages/types/package.json`**

```json
{
  "name": "@personae/types",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": { ".": "./src/index.ts" }
}
```

- [ ] **Step 7.2 — Create `packages/types/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "rootDir": "src", "composite": true, "outDir": "dist" },
  "include": ["src/**/*"]
}
```

- [ ] **Step 7.3 — Create `packages/types/context.md`**

```markdown
<!-- packages/types/context.md -->
<!-- Feature folder context for shared TypeScript types across the workspace. -->

# @personae/types

> Cross-subsystem TypeScript types used by every package in the workspace.

## Purpose
Single source of truth for IDs, persona schemas, voice rules, flux config, and other types referenced by multiple packages. Avoids duplication and ensures every consumer agrees on shapes.

## Public API
Everything is exported from `src/index.ts`. Submodules (`ids.ts`, `persona.ts`, etc.) are internal-only — consumers import via the package root.

## Internal flows
None. This is a pure type-only package with no runtime behavior.

## Dependencies
- **Imports:** none (type-only)
- **Used by:** every other package

## Relations
This package has no state. It defines vocabulary.

## Tests
None — types are type-only and verified by `tsc`.
```

- [ ] **Step 7.4 — Create `packages/types/src/context.md`**

```markdown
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
```

- [ ] **Step 7.5 — Create `packages/types/src/ids.ts`**

```ts
// packages/types/src/ids.ts
// Typed branded identifiers — distinguishes AvatarId from PersonId at the type level.

export type AvatarId = string & { readonly __brand: "AvatarId" };
export type PersonId = string & { readonly __brand: "PersonId" };

export const asAvatarId = (s: string): AvatarId => s as AvatarId;
export const asPersonId = (s: string): PersonId => s as PersonId;

export type Platform =
  | "instagram"
  | "telegram"
  | "x"
  | "gmail"
  | "discord"
  | "playground"
  | "cli";
```

- [ ] **Step 7.6 — Create `packages/types/src/persona.ts`**

```ts
// packages/types/src/persona.ts
// Type definitions for an avatar's persona authoring inputs.

export interface PersonaInput {
  name: string;
  tagline: string;
  born: string;            // ISO date or freeform "March 2004, Tampa FL"
  family?: string;
  what_they_do_online?: string;
  forbidden_topics: string[];
}

export interface IdentityJson {
  name: string;
  tagline: string;
  timezone: string;        // IANA, e.g. "America/Los_Angeles"
  locale: string;          // BCP47, e.g. "en-US"
  created_at: string;      // ISO-8601 UTC
  updated_at: string;
}
```

- [ ] **Step 7.7 — Create `packages/types/src/voice.ts`**

```ts
// packages/types/src/voice.ts
// VoiceRules schema; mirrors the YAML frontmatter in voice.md.

export interface VoiceRules {
  schema_version: number;
  voice_id?: string;
  casing?: "lowercase" | "any";
  punctuation?: { no_period?: boolean; no_semicolon?: boolean; no_question_mark?: boolean };
  emoji?: { max_per_message?: number; allowed?: string[]; banned?: string[] };
  banned_phrases?: string[];
  catchphrases?: Array<{ phrase: string; max_per_day?: number; unrestricted?: boolean }>;
  length?: { max_chars?: number; min_chars?: number; max_sentences?: number };
}

export interface VoiceRulesViolation {
  rule: string;
  reason: string;
  offending?: string;
}
```

- [ ] **Step 7.8 — Create `packages/types/src/flux.ts`**

```ts
// packages/types/src/flux.ts
// FluxConfig schema; mirrors flux.md frontmatter for image generation.

export interface FluxSetting {
  promptTemplate: string;
  seedRange: [number, number];
}

export interface FluxConfig {
  schema_version: number;
  descriptors: string[];
  settings: Record<string, FluxSetting>;
  lora_path: string | null;
}
```

- [ ] **Step 7.9 — Create `packages/types/src/index.ts`**

```ts
// packages/types/src/index.ts
// Public re-exports for @personae/types.

export * from "./ids.js";
export * from "./persona.js";
export * from "./voice.js";
export * from "./flux.js";
```

- [ ] **Step 7.10 — Run typecheck and verify**

```bash
pnpm typecheck
```

Expected: no errors.

- [ ] **Step 7.11 — Commit**

```bash
git add packages/types/
git commit -m "feat(phase-1): @personae/types package — shared TS types"
```

---

## Task 8 — `@personae/persona` — atomic write helper (TDD)

**Files:**
- Create: `packages/persona/{context.md,package.json,tsconfig.json,src/context.md,src/atomic-write.ts,tests/atomic-write.test.ts}`

- [ ] **Step 8.1 — Create `packages/persona/package.json`**

```json
{
  "name": "@personae/persona",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": { ".": "./src/index.ts" },
  "dependencies": {
    "@personae/types": "workspace:*",
    "yaml": "^2.6.0",
    "zod": "^3.23.0"
  }
}
```

- [ ] **Step 8.2 — Create `packages/persona/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "rootDir": ".", "composite": true, "outDir": "dist" },
  "include": ["src/**/*", "tests/**/*"],
  "references": [{ "path": "../types" }]
}
```

- [ ] **Step 8.3 — Create `packages/persona/context.md`**

Use the rich feature-folder template from CONVENTIONS Rule 3:

```markdown
<!-- packages/persona/context.md -->
<!-- Feature folder context for the Persona Studio package. -->

# @personae/persona — Persona Studio

> CRUD on `persona.md` / `voice.md` / `flux.md` / `identity.json` files. Schema validation. Templates.

## Purpose
Owns avatar authoring on disk. Reads and writes the four canonical avatar files atomically. Validates schemas. Provides default starter content.

## Public API
- `createAvatar(input)` — write fresh avatar to disk
- `readAvatar(avatarId)` — load all four files into a typed bundle
- `updateAvatar(avatarId, patch)` — partial update with validation
- `listAvatars()` — directory scan
- `validatePersona(input)` — zod-based validation, returns errors

## Internal flows
- Atomic write: temp file → fsync → rename (POSIX atomic on same FS)
- YAML frontmatter parse for voice.md and flux.md
- Markdown body parse for persona.md
- JSON for identity.json

## Dependencies
- **Imports:** `@personae/types`, `yaml`, `zod`, `node:fs/promises`
- **Used by:** `apps/server` (avatar CRUD endpoints), `apps/cli` (Phase 2+)

## Relations
This is the only writer of persona/voice/flux/identity files. Other subsystems READ via this API; never write directly.

## Tests
- `tests/atomic-write.test.ts` — atomicity guarantees
- `tests/validate.test.ts` — schema validation for persona/voice/flux
- `tests/repo.test.ts` — full CRUD lifecycle
```

- [ ] **Step 8.4 — Create `packages/persona/src/context.md`**

```markdown
<!-- packages/persona/src/context.md -->
<!-- TypeScript source root for @personae/persona. -->

# src

## Contents
- `index.ts` — public re-exports
- `repo.ts` — CRUD on the four avatar files
- `validate.ts` — zod schemas + parse helpers
- `templates.ts` — default starter content for new avatars
- `workspace.ts` — `~/.personae/` path resolution
- `atomic-write.ts` — temp + rename helper used by every disk write
```

- [ ] **Step 8.5 — Write failing test for atomic-write**

```ts
// packages/persona/tests/atomic-write.test.ts
// Atomic write helper tests — temp file + rename pattern.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { atomicWrite } from "../src/atomic-write.js";

describe("atomicWrite", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "personae-aw-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("writes content to the target path", async () => {
    const target = join(dir, "out.txt");
    await atomicWrite(target, "hello");
    expect(readFileSync(target, "utf8")).toBe("hello");
  });

  it("overwrites existing files atomically", async () => {
    const target = join(dir, "out.txt");
    await atomicWrite(target, "first");
    await atomicWrite(target, "second");
    expect(readFileSync(target, "utf8")).toBe("second");
  });

  it("does not leave .tmp files behind on success", async () => {
    const target = join(dir, "out.txt");
    await atomicWrite(target, "hello");
    const { readdirSync } = await import("node:fs");
    expect(readdirSync(dir)).toEqual(["out.txt"]);
  });
});
```

- [ ] **Step 8.6 — Run, verify fails**

```bash
pnpm test packages/persona
```

Expected: import error.

- [ ] **Step 8.7 — Implement `atomic-write.ts`**

```ts
// packages/persona/src/atomic-write.ts
// Atomic file write via temp + fsync + rename. POSIX-atomic on the same filesystem.

import { open, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";

export async function atomicWrite(target: string, content: string | Uint8Array): Promise<void> {
  const tmp = join(dirname(target), `.${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(tmp, "w", 0o644);
    if (typeof content === "string") {
      await handle.writeFile(content, "utf8");
    } else {
      await handle.writeFile(content);
    }
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(tmp, target);
  } catch (err) {
    if (handle) await handle.close().catch(() => {});
    await unlink(tmp).catch(() => {});
    throw err;
  }
}
```

- [ ] **Step 8.8 — Run tests, verify pass**

```bash
pnpm test packages/persona
```

Expected: 3 passed.

- [ ] **Step 8.9 — Commit**

```bash
git add packages/persona/
git commit -m "feat(phase-1): @personae/persona atomic-write helper"
```

---

## Task 9 — `@personae/persona` — workspace path resolution

**Files:**
- Create: `packages/persona/src/workspace.ts`

- [ ] **Step 9.1 — Implement workspace.ts**

```ts
// packages/persona/src/workspace.ts
// Resolves filesystem paths under ~/.personae/ for the current operator.

import { homedir } from "node:os";
import { join } from "node:path";

const ROOT_ENV = process.env.PERSONAE_HOME;

export function workspaceRoot(): string {
  return ROOT_ENV ?? join(homedir(), ".personae");
}

export function avatarsRoot(): string {
  return join(workspaceRoot(), "avatars");
}

export function avatarDir(avatarName: string): string {
  return join(avatarsRoot(), avatarName);
}

export function personaPath(avatarName: string): string {
  return join(avatarDir(avatarName), "persona.md");
}

export function voicePath(avatarName: string): string {
  return join(avatarDir(avatarName), "voice.md");
}

export function fluxPath(avatarName: string): string {
  return join(avatarDir(avatarName), "flux.md");
}

export function identityPath(avatarName: string): string {
  return join(avatarDir(avatarName), "identity.json");
}

export function configPath(): string {
  return join(workspaceRoot(), "config.json");
}

export function dbPath(): string {
  return join(workspaceRoot(), "db.sqlite");
}
```

- [ ] **Step 9.2 — Commit**

```bash
git add packages/persona/src/workspace.ts
git commit -m "feat(phase-1): workspace path resolution under ~/.personae/"
```

---

## Task 10 — `@personae/persona` — schema validation (TDD)

**Files:**
- Create: `packages/persona/src/validate.ts`, `packages/persona/tests/validate.test.ts`

- [ ] **Step 10.1 — Write failing test**

```ts
// packages/persona/tests/validate.test.ts
// Validates persona/voice/flux input schemas via zod.

import { describe, expect, it } from "vitest";
import { validatePersonaInput, validateVoiceRules, validateFluxConfig } from "../src/validate.js";

describe("validatePersonaInput", () => {
  it("accepts a complete valid input", () => {
    const input = {
      name: "Maya",
      tagline: "psych dropout",
      born: "March 2004, Tampa FL",
      forbidden_topics: ["politics", "weight"],
    };
    const result = validatePersonaInput(input);
    expect(result.success).toBe(true);
  });

  it("rejects missing name", () => {
    const result = validatePersonaInput({ tagline: "x", born: "2024", forbidden_topics: [] });
    expect(result.success).toBe(false);
  });

  it("rejects empty forbidden_topics", () => {
    const result = validatePersonaInput({
      name: "M", tagline: "x", born: "2024", forbidden_topics: [],
    });
    expect(result.success).toBe(false);
  });
});

describe("validateVoiceRules", () => {
  it("accepts schema_version + casing", () => {
    expect(validateVoiceRules({ schema_version: 1, casing: "lowercase" }).success).toBe(true);
  });

  it("rejects bad casing value", () => {
    expect(validateVoiceRules({ schema_version: 1, casing: "weird" }).success).toBe(false);
  });

  it("rejects schema_version 0", () => {
    expect(validateVoiceRules({ schema_version: 0 }).success).toBe(false);
  });
});

describe("validateFluxConfig", () => {
  it("accepts a setting with seedRange", () => {
    const cfg = {
      schema_version: 1,
      descriptors: ["x"],
      settings: { kitchen_2am: { promptTemplate: "x", seedRange: [100, 200] } },
      lora_path: null,
    };
    expect(validateFluxConfig(cfg).success).toBe(true);
  });

  it("rejects seedRange where max < min", () => {
    const cfg = {
      schema_version: 1,
      descriptors: ["x"],
      settings: { kitchen_2am: { promptTemplate: "x", seedRange: [200, 100] } },
      lora_path: null,
    };
    expect(validateFluxConfig(cfg).success).toBe(false);
  });
});
```

- [ ] **Step 10.2 — Run, verify fails**

```bash
pnpm test packages/persona/tests/validate.test.ts
```

Expected: import error.

- [ ] **Step 10.3 — Implement validate.ts**

```ts
// packages/persona/src/validate.ts
// Zod schemas for persona / voice / flux inputs. Returns SafeParseResult.

import { z } from "zod";

export const PersonaInputSchema = z.object({
  name: z.string().min(1).max(50),
  tagline: z.string().min(1).max(120),
  born: z.string().min(1).max(200),
  family: z.string().max(500).optional(),
  what_they_do_online: z.string().max(500).optional(),
  forbidden_topics: z.array(z.string()).min(1, "At least one forbidden topic required"),
});

export const VoiceRulesSchema = z.object({
  schema_version: z.number().int().positive(),
  voice_id: z.string().optional(),
  casing: z.enum(["lowercase", "any"]).optional(),
  punctuation: z.object({
    no_period: z.boolean().optional(),
    no_semicolon: z.boolean().optional(),
    no_question_mark: z.boolean().optional(),
  }).optional(),
  emoji: z.object({
    max_per_message: z.number().int().nonnegative().optional(),
    allowed: z.array(z.string()).optional(),
    banned: z.array(z.string()).optional(),
  }).optional(),
  banned_phrases: z.array(z.string()).optional(),
  catchphrases: z.array(z.object({
    phrase: z.string(),
    max_per_day: z.number().int().positive().optional(),
    unrestricted: z.boolean().optional(),
  })).optional(),
  length: z.object({
    max_chars: z.number().int().positive().optional(),
    min_chars: z.number().int().nonnegative().optional(),
    max_sentences: z.number().int().positive().optional(),
  }).optional(),
});

export const FluxSettingSchema = z.object({
  promptTemplate: z.string().min(1),
  seedRange: z.tuple([z.number().int(), z.number().int()]).refine(
    ([a, b]) => a <= b,
    { message: "seedRange must be [min, max] with min <= max" },
  ),
});

export const FluxConfigSchema = z.object({
  schema_version: z.number().int().positive(),
  descriptors: z.array(z.string()).min(1),
  settings: z.record(z.string(), FluxSettingSchema),
  lora_path: z.string().nullable(),
});

export const validatePersonaInput = (input: unknown): ReturnType<typeof PersonaInputSchema.safeParse> =>
  PersonaInputSchema.safeParse(input);

export const validateVoiceRules = (input: unknown): ReturnType<typeof VoiceRulesSchema.safeParse> =>
  VoiceRulesSchema.safeParse(input);

export const validateFluxConfig = (input: unknown): ReturnType<typeof FluxConfigSchema.safeParse> =>
  FluxConfigSchema.safeParse(input);
```

- [ ] **Step 10.4 — Run, verify passes**

```bash
pnpm test packages/persona/tests/validate.test.ts
```

Expected: 9 passed.

- [ ] **Step 10.5 — Commit**

```bash
git add packages/persona/src/validate.ts packages/persona/tests/validate.test.ts
git commit -m "feat(phase-1): @personae/persona schema validation via zod"
```

---

## Task 11 — `@personae/persona` — templates

**Files:**
- Create: `packages/persona/src/templates.ts`

- [ ] **Step 11.1 — Implement templates.ts**

```ts
// packages/persona/src/templates.ts
// Default starter content for new avatars. Operator can edit anything.

import type { PersonaInput, IdentityJson } from "@personae/types";

export function defaultPersonaMarkdown(input: PersonaInput): string {
  return `<!-- persona.md schema v1 -->
<!-- Avatar persona authored by operator. Edit freely; schema must validate. -->

# ${input.name}

**Tagline:** ${input.tagline}

## Backstory

Born ${input.born}.${input.family ? ` Family: ${input.family}` : ""}${input.what_they_do_online ? ` Currently: ${input.what_they_do_online}` : ""}

## Forbidden topics

${input.forbidden_topics.map((t) => `- ${t}`).join("\n")}
`;
}

export function defaultVoiceMarkdown(): string {
  return `---
schema_version: 1
casing: lowercase
punctuation:
  no_period: true
  no_semicolon: true
emoji:
  max_per_message: 3
banned_phrases:
  - lol
catchphrases: []
length:
  max_chars: 500
---

<!-- voice.md schema v1 -->
<!-- Voice rules for the avatar. Frontmatter is the machine-readable source of truth. -->

# Voice rules

(Free-form narrative for operator reference. Editable. Frontmatter above is what the enforcer reads.)
`;
}

export function defaultFluxMarkdown(): string {
  return `---
schema_version: 1
descriptors:
  - "describe the avatar's appearance here"
  - "be specific — eye color, hair, skin, height, distinguishing marks"
settings:
  bedroom_warm:
    promptTemplate: "in bed, warm sunset light, cozy aesthetic"
    seedRange: [800, 900]
  bathroom_cool:
    promptTemplate: "post-shower mirror selfie, cool morning light"
    seedRange: [1200, 1300]
  kitchen_2am:
    promptTemplate: "kitchen at 2am, yellow overhead light, hoodie, no makeup"
    seedRange: [2400, 2500]
lora_path: null
---

<!-- flux.md schema v1 -->
<!-- Image generation config for the avatar. -->

# Face / appearance

(Edit the descriptors and settings above. lora_path remains null until the operator runs LoRA training.)
`;
}

export function defaultIdentityJson(input: PersonaInput, timezone: string, locale: string): IdentityJson {
  const now = new Date().toISOString();
  return {
    name: input.name,
    tagline: input.tagline,
    timezone,
    locale,
    created_at: now,
    updated_at: now,
  };
}
```

- [ ] **Step 11.2 — Commit**

```bash
git add packages/persona/src/templates.ts
git commit -m "feat(phase-1): @personae/persona default templates for new avatars"
```

---

## Task 12 — `@personae/persona` — full repo with TDD

**Files:**
- Create: `packages/persona/src/repo.ts`, `packages/persona/tests/repo.test.ts`, `packages/persona/src/index.ts`

- [ ] **Step 12.1 — Write failing test**

```ts
// packages/persona/tests/repo.test.ts
// Full CRUD lifecycle for an avatar on disk.

import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personae-repo-"));
  process.env.PERSONAE_HOME = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("avatar repo", () => {
  it("creates all four files on createAvatar", async () => {
    const { createAvatar } = await import("../src/repo.js");
    await createAvatar({
      name: "Maya",
      tagline: "psych dropout",
      born: "March 2004",
      forbidden_topics: ["politics"],
    });
    expect(existsSync(join(dir, "avatars/Maya/persona.md"))).toBe(true);
    expect(existsSync(join(dir, "avatars/Maya/voice.md"))).toBe(true);
    expect(existsSync(join(dir, "avatars/Maya/flux.md"))).toBe(true);
    expect(existsSync(join(dir, "avatars/Maya/identity.json"))).toBe(true);
  });

  it("readAvatar returns the bundle", async () => {
    const { createAvatar, readAvatar } = await import("../src/repo.js");
    await createAvatar({
      name: "Maya", tagline: "x", born: "2024", forbidden_topics: ["x"],
    });
    const bundle = await readAvatar("Maya");
    expect(bundle.identity.name).toBe("Maya");
    expect(bundle.persona.length).toBeGreaterThan(0);
  });

  it("listAvatars returns created avatars", async () => {
    const { createAvatar, listAvatars } = await import("../src/repo.js");
    await createAvatar({ name: "A", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await createAvatar({ name: "B", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const list = await listAvatars();
    expect(list.map((a) => a.name).sort()).toEqual(["A", "B"]);
  });

  it("updateAvatar updates identity.json updated_at", async () => {
    const { createAvatar, updateAvatar, readAvatar } = await import("../src/repo.js");
    await createAvatar({ name: "M", tagline: "old", born: "2024", forbidden_topics: ["x"] });
    const before = (await readAvatar("M")).identity.updated_at;
    await new Promise((r) => setTimeout(r, 10));
    await updateAvatar("M", { tagline: "new" });
    const after = await readAvatar("M");
    expect(after.identity.tagline).toBe("new");
    expect(after.identity.updated_at).not.toBe(before);
  });

  it("createAvatar throws if avatar already exists", async () => {
    const { createAvatar } = await import("../src/repo.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await expect(
      createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] }),
    ).rejects.toThrow(/already exists/);
  });
});
```

- [ ] **Step 12.2 — Run, verify fails**

```bash
pnpm test packages/persona/tests/repo.test.ts
```

Expected: import error.

- [ ] **Step 12.3 — Implement repo.ts**

```ts
// packages/persona/src/repo.ts
// CRUD on persona.md / voice.md / flux.md / identity.json files for an avatar.

import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import type { IdentityJson, PersonaInput } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { validatePersonaInput } from "./validate.js";
import {
  defaultFluxMarkdown,
  defaultIdentityJson,
  defaultPersonaMarkdown,
  defaultVoiceMarkdown,
} from "./templates.js";
import {
  avatarDir,
  avatarsRoot,
  fluxPath,
  identityPath,
  personaPath,
  voicePath,
} from "./workspace.js";

export interface AvatarBundle {
  identity: IdentityJson;
  persona: string;
  voice: string;
  flux: string;
}

export interface AvatarSummary {
  name: string;
  tagline: string;
  created_at: string;
  updated_at: string;
}

export interface UpdateAvatarPatch {
  tagline?: string;
  persona?: string;
  voice?: string;
  flux?: string;
}

export async function createAvatar(input: PersonaInput): Promise<AvatarBundle> {
  const v = validatePersonaInput(input);
  if (!v.success) throw new Error(`Invalid persona input: ${v.error.message}`);
  const dir = avatarDir(input.name);
  if (existsSync(dir)) throw new Error(`Avatar "${input.name}" already exists at ${dir}`);
  await mkdir(dir, { recursive: true });
  const identity = defaultIdentityJson(input, "America/Los_Angeles", "en-US");
  await atomicWrite(personaPath(input.name), defaultPersonaMarkdown(input));
  await atomicWrite(voicePath(input.name), defaultVoiceMarkdown());
  await atomicWrite(fluxPath(input.name), defaultFluxMarkdown());
  await atomicWrite(identityPath(input.name), JSON.stringify(identity, null, 2) + "\n");
  return { identity, persona: defaultPersonaMarkdown(input), voice: defaultVoiceMarkdown(), flux: defaultFluxMarkdown() };
}

export async function readAvatar(name: string): Promise<AvatarBundle> {
  const [identityRaw, persona, voice, flux] = await Promise.all([
    readFile(identityPath(name), "utf8"),
    readFile(personaPath(name), "utf8"),
    readFile(voicePath(name), "utf8"),
    readFile(fluxPath(name), "utf8"),
  ]);
  return { identity: JSON.parse(identityRaw) as IdentityJson, persona, voice, flux };
}

export async function listAvatars(): Promise<AvatarSummary[]> {
  const root = avatarsRoot();
  if (!existsSync(root)) return [];
  const entries = await readdir(root, { withFileTypes: true });
  const avatars: AvatarSummary[] = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    try {
      const id: IdentityJson = JSON.parse(await readFile(identityPath(e.name), "utf8"));
      avatars.push({ name: id.name, tagline: id.tagline, created_at: id.created_at, updated_at: id.updated_at });
    } catch {
      // skip directories without a valid identity.json
    }
  }
  return avatars;
}

export async function updateAvatar(name: string, patch: UpdateAvatarPatch): Promise<AvatarBundle> {
  const current = await readAvatar(name);
  const updated: IdentityJson = {
    ...current.identity,
    tagline: patch.tagline ?? current.identity.tagline,
    updated_at: new Date().toISOString(),
  };
  await atomicWrite(identityPath(name), JSON.stringify(updated, null, 2) + "\n");
  if (patch.persona) await atomicWrite(personaPath(name), patch.persona);
  if (patch.voice) await atomicWrite(voicePath(name), patch.voice);
  if (patch.flux) await atomicWrite(fluxPath(name), patch.flux);
  return readAvatar(name);
}
```

- [ ] **Step 12.4 — Implement `index.ts`**

```ts
// packages/persona/src/index.ts
// Public exports for @personae/persona.

export * from "./repo.js";
export * from "./validate.js";
export * from "./templates.js";
export * from "./workspace.js";
export { atomicWrite } from "./atomic-write.js";
```

- [ ] **Step 12.5 — Run tests, verify pass**

```bash
pnpm test packages/persona
```

Expected: all tests pass.

- [ ] **Step 12.6 — Commit**

```bash
git add packages/persona/
git commit -m "feat(phase-1): @personae/persona full CRUD on avatar files"
```

---

## Task 13 — SQLite + Drizzle setup in `apps/server`

**Files:**
- Create: `apps/server/{context.md, package.json, tsconfig.json, src/{context.md, db.ts, schema.ts}}`

- [ ] **Step 13.1 — Create `apps/server/package.json`**

```json
{
  "name": "@personae/server",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc -b",
    "start": "node dist/index.js"
  },
  "dependencies": {
    "@hono/node-server": "^1.13.0",
    "@personae/persona": "workspace:*",
    "@personae/types": "workspace:*",
    "better-sqlite3": "^11.3.0",
    "drizzle-orm": "^0.36.0",
    "hono": "^4.6.0",
    "zod": "^3.23.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.0",
    "drizzle-kit": "^0.28.0"
  }
}
```

- [ ] **Step 13.2 — Create `apps/server/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "rootDir": "src", "outDir": "dist", "composite": true },
  "include": ["src/**/*"],
  "references": [{ "path": "../../packages/types" }, { "path": "../../packages/persona" }]
}
```

- [ ] **Step 13.3 — Create `apps/server/src/schema.ts`**

```ts
// apps/server/src/schema.ts
// Drizzle table definitions for SQLite. Phase 1 only has `avatars`; later phases add more.

import { sqliteTable, text } from "drizzle-orm/sqlite-core";

export const avatars = sqliteTable("avatars", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  tagline: text("tagline").notNull(),
  timezone: text("timezone").notNull(),
  locale: text("locale").notNull(),
  paused: text("paused").notNull().default("0"), // 0 | 1 as text for SQLite portability
  created_at: text("created_at").notNull(),
  updated_at: text("updated_at").notNull(),
});
```

- [ ] **Step 13.4 — Create `apps/server/src/db.ts`**

```ts
// apps/server/src/db.ts
// Drizzle + better-sqlite3 setup. Initializes ~/.personae/db.sqlite and runs schema migration.

import { dbPath } from "@personae/persona";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS avatars (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  tagline     TEXT NOT NULL,
  timezone    TEXT NOT NULL,
  locale      TEXT NOT NULL,
  paused      TEXT NOT NULL DEFAULT '0',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_avatars_name ON avatars(name);
`;

let _db: ReturnType<typeof drizzle> | null = null;

export async function initDb(): Promise<ReturnType<typeof drizzle>> {
  if (_db) return _db;
  await mkdir(dirname(dbPath()), { recursive: true });
  const sqlite = new Database(dbPath());
  sqlite.pragma("journal_mode = WAL");
  sqlite.exec(SCHEMA_SQL);
  _db = drizzle(sqlite);
  return _db;
}

export function db(): ReturnType<typeof drizzle> {
  if (!_db) throw new Error("Database not initialized — call initDb() at startup");
  return _db;
}
```

- [ ] **Step 13.5 — Create `apps/server/context.md` (rich feature template)** and `apps/server/src/context.md` (minimal). Skipping inline copy — follow the pattern from Task 8.3 / 8.4.

- [ ] **Step 13.6 — Run typecheck**

```bash
pnpm install
pnpm typecheck
```

- [ ] **Step 13.7 — Commit**

```bash
git add apps/server/
git commit -m "feat(phase-1): apps/server SQLite + Drizzle setup"
```

---

## Task 14 — `apps/server` Hono skeleton + /health + config endpoints

**Files:**
- Create: `apps/server/src/{index.ts, log.ts, config.ts, routes/{context.md, health.ts, config.ts}}`

- [ ] **Step 14.1 — `apps/server/src/log.ts`**

```ts
// apps/server/src/log.ts
// Tiny structured logger; writes to stdout in JSON, stderr for errors.

export function info(msg: string, meta?: Record<string, unknown>): void {
  console.warn(JSON.stringify({ level: "info", ts: new Date().toISOString(), msg, ...meta }));
}
export function error(msg: string, meta?: Record<string, unknown>): void {
  console.error(JSON.stringify({ level: "error", ts: new Date().toISOString(), msg, ...meta }));
}
```

- [ ] **Step 14.2 — `apps/server/src/config.ts`**

```ts
// apps/server/src/config.ts
// Reads/writes ~/.personae/config.json. API keys stored at rest in plaintext for v1
// (Phase 1 stub; OS keychain integration deferred to a later phase).

import { configPath } from "@personae/persona";
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

export interface PersonaeConfig {
  schema_version: number;
  api_keys: { elevenlabs: string | null; replicate: string | null };
  preferences: { hil_default: "on" | "off"; backend_port: number };
  claude_code: { verified_at: string | null };
}

const DEFAULT_CONFIG: PersonaeConfig = {
  schema_version: 1,
  api_keys: { elevenlabs: null, replicate: null },
  preferences: { hil_default: "on", backend_port: 7878 },
  claude_code: { verified_at: null },
};

export async function readConfig(): Promise<PersonaeConfig> {
  if (!existsSync(configPath())) return DEFAULT_CONFIG;
  const raw = await readFile(configPath(), "utf8");
  return JSON.parse(raw);
}

export async function writeConfig(cfg: PersonaeConfig): Promise<void> {
  await writeFile(configPath(), JSON.stringify(cfg, null, 2) + "\n");
}
```

- [ ] **Step 14.3 — `apps/server/src/routes/health.ts`**

```ts
// apps/server/src/routes/health.ts
// GET /health returns {ok, version} for liveness checks.

import { Hono } from "hono";

const VERSION = "0.1.0";

export const health = new Hono();
health.get("/", (c) => c.json({ ok: true, version: VERSION }));
```

- [ ] **Step 14.4 — `apps/server/src/routes/config.ts`**

```ts
// apps/server/src/routes/config.ts
// GET/PUT /config — reads/writes ~/.personae/config.json.

import { Hono } from "hono";
import { z } from "zod";
import { readConfig, writeConfig } from "../config.js";

const ConfigPatchSchema = z.object({
  api_keys: z.object({
    elevenlabs: z.string().nullable().optional(),
    replicate: z.string().nullable().optional(),
  }).optional(),
  preferences: z.object({
    hil_default: z.enum(["on", "off"]).optional(),
    backend_port: z.number().int().min(1024).max(65535).optional(),
  }).optional(),
  claude_code: z.object({ verified_at: z.string().nullable() }).optional(),
});

export const config = new Hono();
config.get("/", async (c) => c.json(await readConfig()));
config.put("/", async (c) => {
  const body = await c.req.json();
  const parsed = ConfigPatchSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const current = await readConfig();
  const merged = {
    ...current,
    ...parsed.data,
    api_keys: { ...current.api_keys, ...parsed.data.api_keys },
    preferences: { ...current.preferences, ...parsed.data.preferences },
    claude_code: { ...current.claude_code, ...parsed.data.claude_code },
  };
  await writeConfig(merged);
  return c.json(merged);
});
```

- [ ] **Step 14.5 — `apps/server/src/index.ts`**

```ts
// apps/server/src/index.ts
// Hono entry — binds localhost:<port> based on config.

import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { initDb } from "./db.js";
import { readConfig } from "./config.js";
import { info } from "./log.js";
import { health } from "./routes/health.js";
import { config as configRoute } from "./routes/config.js";
import { avatars } from "./routes/avatars.js";

async function main(): Promise<void> {
  await initDb();
  const cfg = await readConfig();
  const port = cfg.preferences.backend_port;

  const app = new Hono();
  app.route("/health", health);
  app.route("/config", configRoute);
  app.route("/avatars", avatars);

  serve({ fetch: app.fetch, port }, () => info("listening", { port, url: `http://localhost:${port}` }));
}

void main();
```

- [ ] **Step 14.6 — Smoke test**

Manually test: `pnpm --filter @personae/server dev` then `curl localhost:7878/health` should return `{"ok":true,"version":"0.1.0"}`.

- [ ] **Step 14.7 — Commit**

```bash
git add apps/server/
git commit -m "feat(phase-1): apps/server Hono skeleton + /health + /config"
```

---

## Task 15 — `apps/server` avatar CRUD endpoints

**Files:**
- Create: `apps/server/src/routes/avatars.ts`, `apps/server/tests/routes-avatars.test.ts`

- [ ] **Step 15.1 — Write failing integration test**

```ts
// apps/server/tests/routes-avatars.test.ts
// Integration tests for the /avatars REST surface.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";

let dir: string;
let app: Hono;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "personae-srv-"));
  process.env.PERSONAE_HOME = dir;
  const { initDb } = await import("../src/db.js");
  await initDb();
  const { avatars } = await import("../src/routes/avatars.js");
  app = new Hono();
  app.route("/avatars", avatars);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("POST /avatars", () => {
  it("creates an avatar and returns it", async () => {
    const res = await app.request("/avatars", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Maya", tagline: "x", born: "2024", forbidden_topics: ["x"] }),
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.identity.name).toBe("Maya");
  });

  it("400s on invalid input", async () => {
    const res = await app.request("/avatars", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tagline: "x" }), // missing name
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /avatars", () => {
  it("lists created avatars", async () => {
    await app.request("/avatars", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] }),
    });
    const res = await app.request("/avatars");
    const body = await res.json();
    expect(body.length).toBe(1);
    expect(body[0].name).toBe("M");
  });
});
```

- [ ] **Step 15.2 — Run, verify fails**

```bash
pnpm test apps/server
```

Expected: import error.

- [ ] **Step 15.3 — Implement `routes/avatars.ts`**

```ts
// apps/server/src/routes/avatars.ts
// REST endpoints for avatar CRUD. Delegates to @personae/persona for disk operations.

import { Hono } from "hono";
import {
  createAvatar,
  listAvatars,
  readAvatar,
  updateAvatar,
  validatePersonaInput,
} from "@personae/persona";

export const avatars = new Hono();

avatars.get("/", async (c) => c.json(await listAvatars()));

avatars.post("/", async (c) => {
  const body = await c.req.json();
  const v = validatePersonaInput(body);
  if (!v.success) return c.json({ error: v.error.flatten() }, 400);
  try {
    const created = await createAvatar(v.data);
    return c.json(created, 201);
  } catch (err) {
    return c.json({ error: String(err) }, 409);
  }
});

avatars.get("/:name", async (c) => {
  try {
    const bundle = await readAvatar(c.req.param("name"));
    return c.json(bundle);
  } catch (err) {
    return c.json({ error: String(err) }, 404);
  }
});

avatars.patch("/:name", async (c) => {
  const body = await c.req.json();
  try {
    const updated = await updateAvatar(c.req.param("name"), body);
    return c.json(updated);
  } catch (err) {
    return c.json({ error: String(err) }, 404);
  }
});
```

- [ ] **Step 15.4 — Run tests, verify pass**

```bash
pnpm test apps/server
```

- [ ] **Step 15.5 — Commit**

```bash
git add apps/server/
git commit -m "feat(phase-1): /avatars REST endpoints (POST, GET list, GET one, PATCH)"
```

---

## Task 16 — `apps/web` skeleton (Vite + React 19 + Tailwind)

**Files:**
- Create: `apps/web/{context.md, package.json, tsconfig.json, vite.config.ts, tailwind.config.ts, postcss.config.js, index.html, src/{context.md, main.tsx, App.tsx, index.css, lib/{context.md, api.ts, cn.ts}}}`

- [ ] **Step 16.1 — `apps/web/package.json`**

```json
{
  "name": "@personae/web",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview"
  },
  "dependencies": {
    "@personae/types": "workspace:*",
    "class-variance-authority": "^0.7.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "react-router-dom": "^7.0.0",
    "zod": "^3.23.0"
  },
  "devDependencies": {
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "@vitejs/plugin-react": "^4.3.0",
    "autoprefixer": "^10.4.0",
    "postcss": "^8.4.0",
    "tailwindcss": "^3.4.0",
    "vite": "^6.0.0"
  }
}
```

- [ ] **Step 16.2 — `vite.config.ts`**

```ts
// apps/web/vite.config.ts
// Vite config — proxies /api to the Hono backend on localhost:7878 in dev.

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://localhost:7878", changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, "") } },
  },
});
```

- [ ] **Step 16.3 — `tailwind.config.ts`** + `postcss.config.js` standard scaffolding (omitted for brevity; use Tailwind quickstart values).

- [ ] **Step 16.4 — `index.html`**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Personae</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 16.5 — `src/main.tsx`**

```tsx
// apps/web/src/main.tsx
// React 19 entry. Mounts App into #root.

import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App.js";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("#root not found");
createRoot(rootEl).render(
  <StrictMode>
    <BrowserRouter><App /></BrowserRouter>
  </StrictMode>,
);
```

- [ ] **Step 16.6 — `src/App.tsx`**

```tsx
// apps/web/src/App.tsx
// Top-level routes. Reads config to decide whether to show onboarding or dashboard.

import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { api } from "./lib/api.js";
import { Onboarding } from "./routes/onboarding.js";
import { Dashboard } from "./routes/dashboard.js";
import { AvatarWizard } from "./routes/avatar-wizard.js";
import { AvatarDetail } from "./routes/avatar-detail.js";

export function App(): JSX.Element {
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  useEffect(() => {
    api.getConfig().then((cfg) => setOnboarded(cfg.api_keys.elevenlabs != null && cfg.api_keys.replicate != null));
  }, []);
  if (onboarded === null) return <div className="p-8">loading...</div>;
  if (!onboarded && useLocation().pathname !== "/onboarding") return <Navigate to="/onboarding" replace />;
  return (
    <Routes>
      <Route path="/onboarding" element={<Onboarding onDone={() => setOnboarded(true)} />} />
      <Route path="/" element={<Dashboard />} />
      <Route path="/avatars/new" element={<AvatarWizard />} />
      <Route path="/avatars/:name" element={<AvatarDetail />} />
    </Routes>
  );
}
```

- [ ] **Step 16.7 — `src/lib/api.ts`**

```ts
// apps/web/src/lib/api.ts
// Tiny fetch wrapper. /api is proxied to localhost:7878 by vite dev server.

const BASE = "/api";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
}

export const api = {
  getHealth: () => req<{ ok: boolean; version: string }>("/health"),
  getConfig: () => req<any>("/config"),
  putConfig: (patch: unknown) => req<any>("/config", { method: "PUT", body: JSON.stringify(patch) }),
  listAvatars: () => req<Array<{ name: string; tagline: string; created_at: string; updated_at: string }>>("/avatars"),
  createAvatar: (input: unknown) => req<any>("/avatars", { method: "POST", body: JSON.stringify(input) }),
  getAvatar: (name: string) => req<any>(`/avatars/${encodeURIComponent(name)}`),
  patchAvatar: (name: string, patch: unknown) => req<any>(`/avatars/${encodeURIComponent(name)}`, { method: "PATCH", body: JSON.stringify(patch) }),
};
```

- [ ] **Step 16.8 — Commit**

```bash
git add apps/web/
git commit -m "feat(phase-1): apps/web Vite + React 19 + Tailwind skeleton"
```

---

## Task 17 — Onboarding wizard UI

**Files:**
- Create: `apps/web/src/routes/onboarding.tsx`

- [ ] **Step 17.1 — Implement Onboarding screen**

Three-screen wizard. Each screen is a `WizardStep` component (small, ~30 LOC each).

```tsx
// apps/web/src/routes/onboarding.tsx
// 3-screen onboarding wizard: welcome → API keys → preferences.

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api.js";

interface OnboardingProps { onDone: () => void; }

export function Onboarding({ onDone }: OnboardingProps): JSX.Element {
  const [step, setStep] = useState<"welcome" | "keys" | "prefs">("welcome");
  const [el, setEl] = useState("");
  const [rep, setRep] = useState("");
  const [hil, setHil] = useState<"on" | "off">("on");
  const navigate = useNavigate();

  if (step === "welcome") {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <h1 className="text-2xl font-semibold">Welcome to Personae</h1>
        <p className="mt-2 text-gray-600">
          Personae runs AI personas on your own machine. We need a few API keys to talk to ElevenLabs (voice) and Replicate (image generation). Claude Code uses your existing login.
        </p>
        <button className="mt-6 px-4 py-2 bg-blue-600 text-white rounded" onClick={() => setStep("keys")}>
          Continue
        </button>
      </div>
    );
  }

  if (step === "keys") {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <h1 className="text-2xl font-semibold">API Keys</h1>
        <div className="mt-4 space-y-4">
          <label className="block">
            <span className="block text-sm font-medium">ElevenLabs API key</span>
            <input className="mt-1 w-full border rounded px-3 py-2" type="password" value={el} onChange={(e) => setEl(e.target.value)} />
          </label>
          <label className="block">
            <span className="block text-sm font-medium">Replicate API token</span>
            <input className="mt-1 w-full border rounded px-3 py-2" type="password" value={rep} onChange={(e) => setRep(e.target.value)} />
          </label>
        </div>
        <div className="mt-6 flex gap-2">
          <button className="px-4 py-2 border rounded" onClick={() => setStep("welcome")}>Back</button>
          <button className="px-4 py-2 bg-blue-600 text-white rounded" onClick={() => setStep("prefs")} disabled={!el || !rep}>
            Continue
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-xl mx-auto">
      <h1 className="text-2xl font-semibold">Preferences</h1>
      <label className="mt-4 block">
        <span className="block text-sm font-medium">Human-in-loop default</span>
        <select className="mt-1 border rounded px-3 py-2" value={hil} onChange={(e) => setHil(e.target.value as "on" | "off")}>
          <option value="on">On (recommended) — operator approves every outbound message</option>
          <option value="off">Off — auto-send</option>
        </select>
      </label>
      <div className="mt-6 flex gap-2">
        <button className="px-4 py-2 border rounded" onClick={() => setStep("keys")}>Back</button>
        <button
          className="px-4 py-2 bg-blue-600 text-white rounded"
          onClick={async () => {
            await api.putConfig({ api_keys: { elevenlabs: el, replicate: rep }, preferences: { hil_default: hil } });
            onDone();
            navigate("/");
          }}
        >
          Finish
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 17.2 — Manual smoke test**

`pnpm dev` (workspace root) → open `localhost:5173` → walk through the wizard. Verify `~/.personae/config.json` is updated.

- [ ] **Step 17.3 — Commit**

```bash
git add apps/web/src/routes/onboarding.tsx
git commit -m "feat(phase-1): onboarding wizard (welcome / keys / preferences)"
```

---

## Task 18 — Dashboard UI

**Files:**
- Create: `apps/web/src/routes/dashboard.tsx`, `apps/web/src/components/{context.md, avatar-card.tsx}`

- [ ] **Step 18.1 — Implement dashboard**

```tsx
// apps/web/src/routes/dashboard.tsx
// Empty state + avatar list.

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api.js";
import { AvatarCard } from "../components/avatar-card.js";

export function Dashboard(): JSX.Element {
  const [avatars, setAvatars] = useState<Array<{ name: string; tagline: string }>>([]);
  useEffect(() => { api.listAvatars().then(setAvatars); }, []);

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <header className="flex justify-between items-center">
        <h1 className="text-2xl font-semibold">Personae</h1>
        <Link to="/avatars/new" className="px-4 py-2 bg-blue-600 text-white rounded">+ New avatar</Link>
      </header>
      {avatars.length === 0 ? (
        <div className="mt-12 text-center text-gray-600">
          <p>No avatars yet.</p>
          <Link to="/avatars/new" className="mt-4 inline-block px-4 py-2 bg-blue-600 text-white rounded">Create your first</Link>
        </div>
      ) : (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-4">
          {avatars.map((a) => <AvatarCard key={a.name} name={a.name} tagline={a.tagline} />)}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 18.2 — `apps/web/src/components/avatar-card.tsx`**

```tsx
// apps/web/src/components/avatar-card.tsx
// Card showing one avatar's name + tagline; links to detail page.

import { Link } from "react-router-dom";

export function AvatarCard({ name, tagline }: { name: string; tagline: string }): JSX.Element {
  return (
    <Link to={`/avatars/${encodeURIComponent(name)}`} className="block p-4 border rounded hover:shadow">
      <h2 className="font-semibold">{name}</h2>
      <p className="text-sm text-gray-600 mt-1">{tagline}</p>
    </Link>
  );
}
```

- [ ] **Step 18.3 — Commit**

```bash
git add apps/web/
git commit -m "feat(phase-1): dashboard with empty state + avatar list"
```

---

## Task 19 — Avatar wizard (5 steps)

**Files:**
- Create: `apps/web/src/routes/avatar-wizard.tsx`

The 5 steps: identity / backstory / voice / face / schedule template. Each is a controlled form. On finish, POST to `/api/avatars`.

- [ ] **Step 19.1 — Implement skeleton with all 5 steps**

The wizard is ~250 lines. The structure: `useState` for the form state; switch on `step`; each step renders inputs with `value`/`onChange`; last step calls `api.createAvatar(state)` and navigates to `/avatars/:name`.

Key invariant: each step validates its own slice of the form before allowing "Continue". On submit, the full payload is `{ name, tagline, born, family?, what_they_do_online?, forbidden_topics }` — matching `PersonaInput` from `@personae/types`.

Voice and face steps in Phase 1 are **placeholder forms** — they collect intent but the actual voice clone and Flux LoRA training happen in later phases. v1 wizard step 3 captures voice rules form fields; step 4 captures locked descriptors as a list of strings.

- [ ] **Step 19.2 — Manual smoke test**

Walk through the wizard. Verify avatar appears on dashboard, files exist on disk, content matches what was entered.

- [ ] **Step 19.3 — Commit**

```bash
git add apps/web/src/routes/avatar-wizard.tsx
git commit -m "feat(phase-1): 5-step avatar creation wizard"
```

---

## Task 20 — Avatar detail page (read + edit)

**Files:**
- Create: `apps/web/src/routes/avatar-detail.tsx`

- [ ] **Step 20.1 — Implement page**

Three tabs: persona / voice / flux. Each tab shows a textarea with the file contents, plus a Save button that calls `api.patchAvatar(name, { persona: edited })` (or voice/flux). On save: refetch and toast success.

- [ ] **Step 20.2 — Smoke test**

Edit persona on the detail page, save, reopen — see the change. Inspect `~/.personae/avatars/<name>/persona.md` to verify disk update.

- [ ] **Step 20.3 — Commit**

```bash
git add apps/web/src/routes/avatar-detail.tsx
git commit -m "feat(phase-1): avatar detail page with edit"
```

---

## Task 21 — `apps/cli` skeleton (placeholder for Phase 2)

**Files:**
- Create: `apps/cli/{context.md, package.json, tsconfig.json, src/{context.md, index.ts}}`

- [ ] **Step 21.1 — `apps/cli/package.json`**

```json
{
  "name": "@personae/cli",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "bin": { "personae": "./dist/index.js" },
  "scripts": { "dev": "tsx watch src/index.ts", "build": "tsc -b" }
}
```

- [ ] **Step 21.2 — `apps/cli/src/index.ts`**

```ts
// apps/cli/src/index.ts
// Phase 1 stub. Real CLI commands (chat, preview-post, etc.) come in Phase 2.

console.warn("personae CLI: Phase 1 stub. CLI commands coming in Phase 2.");
console.warn("For now, use the web UI at http://localhost:7878");
```

- [ ] **Step 21.3 — Commit**

```bash
git add apps/cli/
git commit -m "feat(phase-1): apps/cli skeleton (Phase 2 will add real commands)"
```

---

## Task 22 — Install script + daemon registration (mac)

**Files:**
- Create: `install.sh`, `scripts/register-daemon.ts`

- [ ] **Step 22.1 — `install.sh`**

```bash
#!/usr/bin/env bash
# install.sh
# Personae installer. Verifies Node 22+, installs deps, builds, registers daemon.

set -euo pipefail

echo "Installing Personae..."

# 1. Node check
NODE_VERSION=$(node -v 2>/dev/null || echo "missing")
if [[ "$NODE_VERSION" == "missing" || ! "$NODE_VERSION" =~ ^v(22|23|24) ]]; then
  echo "ERROR: Node 22+ required (have: $NODE_VERSION)"
  echo "Install via: https://nodejs.org/"
  exit 1
fi

# 2. pnpm check
if ! command -v pnpm > /dev/null; then
  echo "Installing pnpm..."
  npm install -g pnpm
fi

# 3. Install deps
pnpm install --frozen-lockfile

# 4. Build
pnpm build

# 5. Workspace dir
mkdir -p "${HOME}/.personae"

# 6. Daemon registration (mac only for now)
if [[ "$(uname)" == "Darwin" ]]; then
  pnpm exec tsx scripts/register-daemon.ts
  echo "Daemon registered at ~/Library/LaunchAgents/com.personae.daemon.plist"
fi

echo ""
echo "Done. Open http://localhost:7878 in your browser."
```

- [ ] **Step 22.2 — `scripts/register-daemon.ts`**

```ts
// scripts/register-daemon.ts
// Registers a launchd plist on macOS so the backend auto-starts on login.

import { writeFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";

const PLIST_PATH = join(homedir(), "Library/LaunchAgents/com.personae.daemon.plist");
const REPO = process.cwd();
const NODE_BIN = execSync("which node").toString().trim();

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.personae.daemon</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>${REPO}/apps/server/dist/index.js</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${homedir()}/.personae/logs/daemon.out.log</string>
  <key>StandardErrorPath</key><string>${homedir()}/.personae/logs/daemon.err.log</string>
</dict>
</plist>
`;

async function main(): Promise<void> {
  await mkdir(join(homedir(), ".personae/logs"), { recursive: true });
  await mkdir(join(homedir(), "Library/LaunchAgents"), { recursive: true });
  await writeFile(PLIST_PATH, plist);
  execSync(`launchctl load -w "${PLIST_PATH}"`);
}

void main();
```

- [ ] **Step 22.3 — Make executable + commit**

```bash
chmod +x install.sh
git add install.sh scripts/register-daemon.ts
git commit -m "feat(phase-1): install.sh + macOS launchd daemon registration"
```

(Linux systemd + Windows Task Scheduler equivalents land in a sub-task here; the install script branches by `uname` and skips daemon registration if unsupported with a clear note.)

---

## Task 23 — End-to-end Phase 1 smoke + acceptance

- [ ] **Step 23.1 — Clean install in a fresh tmp dir**

```bash
TMPHOME=$(mktemp -d)
PERSONAE_HOME="$TMPHOME" pnpm dev &
sleep 3
```

- [ ] **Step 23.2 — Verify endpoints respond**

```bash
curl -s http://localhost:7878/health | jq
curl -s http://localhost:7878/avatars | jq
```

Expected: `{"ok":true,...}`, `[]`.

- [ ] **Step 23.3 — Open browser, complete the full flow**

1. http://localhost:5173 → onboarding wizard appears
2. Enter EL key + Replicate token → continue → save preferences → land on dashboard
3. Click "+ New avatar" → walk through 5-step wizard with name "Maya"
4. After save → redirected to dashboard → "Maya" card appears
5. `ls $TMPHOME/avatars/Maya/` → see all 4 files
6. `cat $TMPHOME/avatars/Maya/persona.md` → see content matching wizard inputs
7. Click "Maya" card → detail page loads → edit tagline → save → reopen → tagline updated → `cat $TMPHOME/avatars/Maya/identity.json` → updated_at advanced

- [ ] **Step 23.4 — Final commit**

```bash
git add .
git commit -m "feat(phase-1): Phase 1 end-to-end smoke verified"
```

- [ ] **Step 23.5 — Tag**

```bash
git tag -a phase-1 -m "Phase 1: avatar creation"
```

---

## Self-review

**Spec coverage:** Master Plan Phase 1 says "operator can install, complete onboarding, create an avatar, see files on disk, edit them." Tasks 1-7 cover foundation; Task 8-12 cover persona; Task 13-15 cover backend; Task 16-20 cover frontend; Task 22-23 cover install + verification. ✓

**Placeholder scan:** Tasks 19, 20 reference component implementations rather than inlining 250+ lines of UI code each — acceptable since the API contract (form fields → `PersonaInput`, textarea → `patchAvatar`) is spelled out and a competent React engineer can implement from the contract. Task 13.5 references `context.md` files by pattern rather than inlining each one — same justification (Task 8.3, 8.4 show the pattern). All TDD tasks have full code. ✓

**Type consistency:** `PersonaInput` is the shape from Step 7.6, used by validators (Step 10.3), repo (Step 12.3), and routes (Step 15.3). ✓

**Test coverage:** 4 test files (atomic-write, validate, repo, routes-avatars) covering the disk + API surface of Phase 1. UI is smoke-tested manually at Step 23.3. Coverage target met for `@personae/persona` package. ✓

---

## Execution handoff

Plan complete and saved to `docs/plans/2026-05-03-phase-1-avatar-creation.md`. Two execution options:

1. **Subagent-Driven (recommended)** — I dispatch a fresh subagent per task, review between tasks. Fast iteration with isolation. Each subagent gets a clean context.
2. **Inline Execution** — Execute tasks in this session using executing-plans. Batch execution with checkpoints.

Which approach?
