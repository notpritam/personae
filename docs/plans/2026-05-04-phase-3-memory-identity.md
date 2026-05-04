<!-- docs/plans/2026-05-04-phase-3-memory-identity.md -->
<!-- Phase 3 implementation plan — Memory & Identity (per-user / cross-platform). -->

# Phase 3 — Memory & Identity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Per-user / cross-platform identity layer. The avatar gains a managed CRM of "people they know" with `identity_map.jsonl` linking platform handles to canonical `person_id`s, per-platform chat history at `platforms/<p>/<handle>/`, and per-person records at `people/<id>/` (structured facts + two-section likes/dislikes/boundaries/timeline). Operator can manually create persons, link platform handles, edit facts, run a deterministic validator, and merge persons with operator-confirmed auto-resolve. **Trainer + cold summarizer + automatic fact extraction wait for Phase 4 (Orchestrator/HIL) and Phase 5.5 (Generation Engine)**, because they depend on Claude generation that this phase doesn't bring online.

**Architecture:** Implements the canonical Memory sub-spec at `docs/specs/2026-05-03-memory-store.md`. Files = source of truth (per Memory D1); SQLite is a cache for `identity_index` + `fan_index` + `schema_migrations`. Concurrency via per-avatar PQueue + atomic-rename writes (the queue+flock hybrid from D2 simplifies to queue-only in this phase since we're single-process). New on-disk artifacts: `~/.personae/avatars/<name>/identity_map.jsonl`, `people/<person_id>/{identities.json, facts.md (schema v2), likes.md, dislikes.md, boundaries.md, timeline.md, trace_log.jsonl, validator_log.jsonl}`, `platforms/<platform>/<handle>/{chat.jsonl, state.json}`. Backend grows new route surface for people / identity / per-platform / merge / validate. Frontend adds a "People" tab to the avatar detail workspace plus a per-person detail page.

**Tech Stack:** No new dependencies. Reuses TS, Hono, Drizzle, React 19, Vite, Tailwind, vitest, atomic-write helper, and the per-avatar queue pattern. ULID-style IDs for `person_id` (prefix `prs_`).

**What's deferred (explicit non-goals for Phase 3):**

- Trainer (signal aggregation + lessons distillation) → Phase 4 needs HIL queue
- Cold summarizer Claude pass → Phase 5.5 needs `distillSummary` from Generation engine
- Automatic fact extractor on Claude reply → Phase 5.5 needs the full Generation reply pipeline
- Validator's optional Claude-augmented pass → Phase 5.5
- 30-min interval validator + daily summarizer cron → Phase 4's Orchestrator scheduler
- HIL queue surface for stated/stated fact conflicts → Phase 4
- `dont_do.md` / `do_more.md` files → Trainer-written, deferred
- `lessons.md` (per-avatar cross-user lessons) → Trainer-written, deferred

What ships instead: the data model, the disk layout, manual entry UIs, a deterministic on-message validator that can be triggered manually or on a manual chat-message append, the manual person-merge UX, and recovery/repair on startup.

---

## Phase 3 file additions / modifications

```
packages/types/src/
├── facts.ts            (new)         Fact, FactDelta, FactConfidence, FactStatus types (schema v2)
├── identity.ts         (new)         IdentityMapEntry, ContextBundle types
├── people.ts           (new)         Person record types (markdown sub-files merged)
└── index.ts            (modified)    re-export new modules

packages/persona/src/
├── ids.ts                   (new)    shared newId() helper for prs_/ast_/evt_/mem_ prefixes
├── identity.ts              (new)    identity_map.jsonl + SQLite cache; resolveIdentity, createPerson, identitiesOf
├── platform-thread.ts       (new)    per-platform chat.jsonl + state.json CRUD
├── people.ts                (new)    per-person record CRUD (facts, likes/dislikes/boundaries/timeline)
├── facts.ts                 (new)    facts.md schema v2 parsing/rendering, conflict-resolution policy
├── load-context.ts          (new)    loadContext(personId, platform, handle) → ContextBundle
├── validator.ts             (new)    deterministic regex/string match validator (no Claude pass yet)
├── merge.ts                 (new)    13-step manual merge with auto-resolve (Strict/Default/Aggressive)
├── migrations.ts            (new)    forward-only file-format migrations + schema_migrations table
├── repair.ts                (new)    verifyConsistency on startup; rebuilds identity_index from disk
├── workspace.ts             (modified)    new path resolvers
├── index.ts                 (modified)    re-export new modules
└── tests/
    ├── identity.test.ts          (new, TDD)
    ├── platform-thread.test.ts   (new, TDD)
    ├── people.test.ts            (new, TDD)
    ├── facts.test.ts             (new, TDD — parsing + conflict resolution)
    ├── load-context.test.ts      (new, TDD)
    ├── validator.test.ts         (new, TDD)
    ├── merge.test.ts             (new, TDD — happy path + undo + auto-resolve levels)
    └── repair.test.ts            (new, TDD)

apps/server/src/
├── schema.ts            (modified)    add identity_index, fan_index, schema_migrations tables
├── db.ts                (modified)    SCHEMA_SQL adds the new tables
├── routes/
│   ├── people.ts        (new)         /avatars/:name/people CRUD + /people/:id/{facts,likes,dislikes,boundaries,timeline}
│   ├── identity.ts      (new)         /avatars/:name/identity (map view + lookup)
│   ├── threads.ts       (new)         /avatars/:name/platforms/:platform/:handle/{messages,state}
│   ├── merge.ts         (new)         /avatars/:name/merges (preview + commit + undo)
│   ├── validate.ts      (new)         /avatars/:name/people/:id/validate (manual trigger)
│   └── context.md       (modified)    list new routes
├── index.ts             (modified)    mount new sub-routes; call repair.verifyConsistency on startup
└── tests/
    └── routes-people.test.ts  (new)   integration tests

apps/web/src/
├── lib/api.ts           (modified)    new methods for people / identity / threads / merge / validate
├── components/
│   ├── people-section.tsx          (new)
│   ├── person-detail.tsx           (new) — embedded in route
│   ├── identity-map-view.tsx       (new)
│   ├── thread-viewer.tsx           (new) — read-only message list per (platform, handle)
│   ├── facts-editor.tsx            (new)
│   ├── two-section-editor.tsx      (new) — reusable for likes/dislikes/boundaries/timeline
│   ├── merge-modal.tsx             (new)
│   └── context.md                  (modified)
└── routes/
    ├── avatar-detail.tsx           (modified)    add "People" tab → embeds PeopleSection
    ├── person-detail.tsx           (new) — full-page route /avatars/:name/people/:personId
    └── context.md                  (modified)
```

---

## Conventions (carried over, reaffirmed)

- TDD on every package module (RED → GREEN → commit)
- File headers (Rule 1) and folder context.md (Rule 2 + 3) on every new file/folder
- Pre-commit must pass — `--no-verify` is forbidden
- `exactOptionalPropertyTypes: true` — use the conditional-spread pattern for optional fields (now well-established across Phases 1+2)
- New types live in `@personae/types`, re-exported through one index per package
- Concurrency: per-avatar PQueue serializes file writes; atomic-rename for full rewrites; flock deferred (single-process v1)
- Operator-confirmed merges only — never auto-merge silently (Memory sub-spec hard rule)

---

## Task 1 — Type additions

**Files:**

- Create: `packages/types/src/facts.ts`, `identity.ts`, `people.ts`
- Modify: `packages/types/src/index.ts` (re-export)
- Modify: `packages/types/src/context.md`

- [ ] **Step 1.1 — Create `packages/types/src/facts.ts`:**

```ts
// packages/types/src/facts.ts
// Fact records on people/<person_id>/facts.md (schema v2 with provenance).

export type FactCategory = "location" | "job" | "family" | "pets" | "hobbies" | "preferences";
export type FactConfidence = "stated" | "inferred" | "low";
export type FactStatus = "active" | "superseded" | "aging";

export interface Fact {
  k: FactCategory;
  v: string; // 1-200 chars
  confidence: FactConfidence;
  evidence: string; // quoted message text (or operator-typed reason if manually entered)
  source_msg_id: string; // "operator:<ts>" if manually entered
  added_at: string;
  status: FactStatus;
  superseded_by?: string; // msg id (or operator action id)
  confirmations: string[]; // additional msg ids that confirmed this fact
  last_validated?: string;
  mode: "volunteered" | "asked" | "inferred-then-confirmed" | "inferred" | "operator-entered";
}

export interface FactDelta {
  add: Fact[];
  supersede: { fact_key: string; superseded_by: string }[];
  no_op: number;
}
```

- [ ] **Step 1.2 — Create `packages/types/src/identity.ts`:**

```ts
// packages/types/src/identity.ts
// Identity map entry + context bundle assembled by loadContext for generation.

import type { Platform, PersonId } from "./ids.js";
import type { Fact } from "./facts.js";

export interface IdentityMapEntry {
  platform: Platform;
  handle: string;
  person_id: PersonId;
  linked_at: string;
}

export interface PlatformState {
  schema_version: number;
  last_seen: string | null;
  msg_count: number;
  current_mood: string | null;
  last_topic: string | null;
}

export interface PersonContextSnapshot {
  facts: Fact[];
  likes_md: string; // raw markdown content with both sections
  dislikes_md: string;
  boundaries_md: string;
  timeline_recent: string[]; // tail entries
}

export interface ContextBundle {
  person_id: PersonId;
  identities: IdentityMapEntry[];
  person: PersonContextSnapshot;
  platform_state: PlatformState;
  recent_messages: Array<{ ts: string; dir: "in" | "out"; text: string }>;
  reactivation_mode: boolean; // true if last_seen > 7 days
}
```

- [ ] **Step 1.3 — Create `packages/types/src/people.ts`:**

```ts
// packages/types/src/people.ts
// Per-person record types — identities.json plus the markdown sub-files.

import type { Platform, PersonId } from "./ids.js";

export interface IdentitiesJson {
  person_id: PersonId;
  identities: Array<{ platform: Platform; handle: string; linked_at: string }>;
  display_name?: string; // operator-curated; optional
  notes?: string; // freeform operator note; not used by generation
}

export interface MergeReport {
  survivor: PersonId;
  loser: PersonId;
  ts: string;
  conflicts_resolved: Array<{
    k: string;
    chosen: string;
    rule:
      | "operator"
      | "normalization-equality"
      | "subset-survivor"
      | "subset-loser"
      | "abbreviation-expansion"
      | "stated-supersedes-inferred";
  }>;
  facts_merged: number;
  files_concatenated: string[];
  archived_to: string; // people/_merged/<loser>_into_<survivor>_<ts>/
}

export type AutoResolveLevel = "strict" | "default" | "aggressive";
```

- [ ] **Step 1.4 — Update `packages/types/src/index.ts`:** append re-exports for `./facts.js`, `./identity.js`, `./people.js`.

- [ ] **Step 1.5 — Update `packages/types/src/context.md`** Contents block.

- [ ] **Step 1.6 — Typecheck + commit:**

```
pnpm typecheck
git add packages/types/
git commit -m "feat(phase-3): types for facts (schema v2), identity, people"
```

---

## Task 2 — Workspace path additions + shared `newId`

**Files:**

- Create: `packages/persona/src/ids.ts`
- Modify: `packages/persona/src/workspace.ts`

- [ ] **Step 2.1 — Create `packages/persona/src/ids.ts`** to consolidate the ULID-style id helper used by events/memory/assets (currently each has its own copy):

```ts
// packages/persona/src/ids.ts
// Shared ULID-style id generator. Time-prefix + base36 random; configurable prefix.

export function newPrefixedId(prefix: string): string {
  const time = Date.now().toString(36).padStart(8, "0");
  const rand = Array.from({ length: 14 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  return prefix + (time + rand).slice(0, 22);
}
```

(Existing modules can refactor to use this in a follow-up; not required in this task to avoid scope creep.)

- [ ] **Step 2.2 — Update `packages/persona/src/workspace.ts`** with new path helpers:

```ts
export function identityMapPath(avatarName: string): string {
  return join(avatarDir(avatarName), "identity_map.jsonl");
}
export function peopleDir(avatarName: string): string {
  return join(avatarDir(avatarName), "people");
}
export function personDir(avatarName: string, personId: string): string {
  return join(peopleDir(avatarName), personId);
}
export function personIdentitiesPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "identities.json");
}
export function personFactsPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "facts.md");
}
export function personLikesPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "likes.md");
}
export function personDislikesPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "dislikes.md");
}
export function personBoundariesPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "boundaries.md");
}
export function personTimelinePath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "timeline.md");
}
export function personTraceLogPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "trace_log.jsonl");
}
export function personValidatorLogPath(avatarName: string, personId: string): string {
  return join(personDir(avatarName, personId), "validator_log.jsonl");
}
export function platformsDir(avatarName: string): string {
  return join(avatarDir(avatarName), "platforms");
}
export function platformHandleDir(avatarName: string, platform: string, handle: string): string {
  // Sanitize handle for filesystem — replace any "/" or "\" with "_"
  const safe = handle.replaceAll(/[/\\]/g, "_");
  return join(platformsDir(avatarName), platform, safe);
}
export function platformChatPath(avatarName: string, platform: string, handle: string): string {
  return join(platformHandleDir(avatarName, platform, handle), "chat.jsonl");
}
export function platformStatePath(avatarName: string, platform: string, handle: string): string {
  return join(platformHandleDir(avatarName, platform, handle), "state.json");
}
export function mergedArchiveDir(avatarName: string, mergeStamp: string): string {
  return join(peopleDir(avatarName), "_merged", mergeStamp);
}
```

- [ ] **Step 2.3 — Commit:**

```
git add packages/persona/src/ids.ts packages/persona/src/workspace.ts
git commit -m "feat(phase-3): shared ID helper + workspace paths for people/platforms/identity_map"
```

---

## Task 3 — SQLite schema additions: identity_index, fan_index, schema_migrations

**Files:**

- Modify: `apps/server/src/schema.ts`
- Modify: `apps/server/src/db.ts`

- [ ] **Step 3.1 — Append tables to `apps/server/src/schema.ts`:**

```ts
export const identity_index = sqliteTable(
  "identity_index",
  {
    avatar_id: text("avatar_id").notNull(),
    platform: text("platform").notNull(),
    handle: text("handle").notNull(),
    person_id: text("person_id").notNull(),
    linked_at: text("linked_at").notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.avatar_id, t.platform, t.handle] }),
  }),
);

export const fan_index = sqliteTable(
  "fan_index",
  {
    avatar_id: text("avatar_id").notNull(),
    person_id: text("person_id").notNull(),
    display_name: text("display_name"),
    msg_count: integer("msg_count").notNull().default(0),
    last_seen: text("last_seen"),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.avatar_id, t.person_id] }),
  }),
);

export const schema_migrations = sqliteTable("schema_migrations", {
  file_pattern: text("file_pattern").notNull(),
  from_version: integer("from_version").notNull(),
  to_version: integer("to_version").notNull(),
  ran_at: text("ran_at").notNull(),
});
```

(Add `primaryKey` to the existing imports from `drizzle-orm/sqlite-core`.)

- [ ] **Step 3.2 — Append CREATE TABLE statements to `db.ts` SCHEMA_SQL:**

```sql
CREATE TABLE IF NOT EXISTS identity_index (
  avatar_id  TEXT NOT NULL,
  platform   TEXT NOT NULL,
  handle     TEXT NOT NULL,
  person_id  TEXT NOT NULL,
  linked_at  TEXT NOT NULL,
  PRIMARY KEY (avatar_id, platform, handle)
);
CREATE INDEX IF NOT EXISTS idx_identity_person ON identity_index(avatar_id, person_id);

CREATE TABLE IF NOT EXISTS fan_index (
  avatar_id    TEXT NOT NULL,
  person_id    TEXT NOT NULL,
  display_name TEXT,
  msg_count    INTEGER NOT NULL DEFAULT 0,
  last_seen    TEXT,
  PRIMARY KEY (avatar_id, person_id)
);

CREATE TABLE IF NOT EXISTS schema_migrations (
  file_pattern TEXT NOT NULL,
  from_version INTEGER NOT NULL,
  to_version   INTEGER NOT NULL,
  ran_at       TEXT NOT NULL
);
```

- [ ] **Step 3.3 — Commit:**

```
git add apps/server/src/schema.ts apps/server/src/db.ts
git commit -m "feat(phase-3): SQLite tables for identity_index, fan_index, schema_migrations"
```

---

## Task 4 — Identity layer (TDD)

**Files:**

- Create: `packages/persona/src/identity.ts`, `packages/persona/tests/identity.test.ts`

The identity layer is the cornerstone. Tests cover: resolveIdentity returns null for unknown, createPerson generates `prs_*` ID + writes identities.json + appends to identity_map.jsonl + inserts into SQLite cache, identitiesOf returns reverse lookup, idempotent createPerson when handle already exists.

- [ ] **Step 4.1 — Write `packages/persona/tests/identity.test.ts`:**

```ts
// packages/persona/tests/identity.test.ts
// Tests for the identity layer (identity_map.jsonl + SQLite cache).

import Database from "better-sqlite3";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
let dbPath: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "personae-id-"));
  process.env.PERSONAE_HOME = dir;
  dbPath = join(dir, "db.sqlite");
  const sqlite = new Database(dbPath);
  sqlite.exec(`
    CREATE TABLE identity_index (
      avatar_id  TEXT NOT NULL,
      platform   TEXT NOT NULL,
      handle     TEXT NOT NULL,
      person_id  TEXT NOT NULL,
      linked_at  TEXT NOT NULL,
      PRIMARY KEY (avatar_id, platform, handle)
    );
  `);
  sqlite.close();
  const { setIdentityDb } = await import("../src/identity.js");
  setIdentityDb(new Database(dbPath));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("identity layer", () => {
  it("resolveIdentity returns null for unknown handle", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { resolveIdentity } = await import("../src/identity.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    expect(await resolveIdentity("M", "instagram", "@unknown")).toBeNull();
  });

  it("createPerson generates prs_* id + writes identities.json + identity_map", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { createPerson, resolveIdentity } = await import("../src/identity.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const id = await createPerson("M", "instagram", "@user447");
    expect(id).toMatch(/^prs_/);
    expect(await resolveIdentity("M", "instagram", "@user447")).toBe(id);
    expect(existsSync(join(dir, "avatars/M/people", id, "identities.json"))).toBe(true);
    expect(existsSync(join(dir, "avatars/M/identity_map.jsonl"))).toBe(true);
  });

  it("createPerson is idempotent when handle already linked", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { createPerson } = await import("../src/identity.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const id1 = await createPerson("M", "instagram", "@user447");
    const id2 = await createPerson("M", "instagram", "@user447");
    expect(id2).toBe(id1);
  });

  it("identitiesOf returns all (platform, handle) for a person", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { createPerson, addIdentity, identitiesOf } = await import("../src/identity.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const id = await createPerson("M", "instagram", "@user447");
    await addIdentity("M", id, "telegram", "@john_doe");
    const list = await identitiesOf("M", id);
    expect(list).toHaveLength(2);
    expect(list.map((e) => e.platform).sort()).toEqual(["instagram", "telegram"]);
  });

  it("addIdentity rejects when (platform, handle) already linked to a different person", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { createPerson, addIdentity } = await import("../src/identity.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const a = await createPerson("M", "instagram", "@user447");
    const b = await createPerson("M", "instagram", "@user448");
    await expect(addIdentity("M", b, "instagram", "@user447")).rejects.toThrow(/already linked/);
    void a; // avoid unused-var lint
  });
});
```

- [ ] **Step 4.2 — Run, verify RED.**

- [ ] **Step 4.3 — Implement `packages/persona/src/identity.ts`** with the SQLite-cache + JSONL-canonical pattern from the Memory sub-spec D3. The module exposes:
  - `setIdentityDb(db: Database)` — set the SQLite handle (called once at startup; tests inject)
  - `resolveIdentity(name, platform, handle): Promise<PersonId | null>` — SQLite lookup, falls back to JSONL scan if cache miss
  - `createPerson(name, platform, handle): Promise<PersonId>` — idempotent: if (platform, handle) already mapped, return existing person_id; else create new
  - `addIdentity(name, personId, platform, handle): Promise<void>` — link a (platform, handle) to an existing person; reject if already linked elsewhere
  - `identitiesOf(name, personId): Promise<IdentityMapEntry[]>`
  - On every write: append to identity_map.jsonl AND insert into SQLite (both, atomic via per-avatar PQueue)

Reuse the existing `atomicWrite` helper. Reuse `newPrefixedId("prs_")` from `ids.ts`. Use `better-sqlite3` synchronous API for the cache.

- [ ] **Step 4.4 — Run, verify GREEN.**

- [ ] **Step 4.5 — Commit:**

```
git add packages/persona/src/identity.ts packages/persona/tests/identity.test.ts
git commit -m "feat(phase-3): identity layer (identity_map.jsonl + SQLite cache) with TDD"
```

---

## Task 5 — Per-platform thread state (TDD)

**Files:**

- Create: `packages/persona/src/platform-thread.ts`, `packages/persona/tests/platform-thread.test.ts`

Stores chat history under `platforms/<platform>/<handle>/` as `chat.jsonl` (append-only) + `state.json` (last_seen, msg_count, current_mood, last_topic).

- [ ] **Step 5.1 — Write tests** covering: appendMessage adds a JSONL row + bumps state.json msg_count + updates last_seen; readChatTail returns last N; readPlatformState returns defaults when no file; updatePlatformState patches and bumps timestamp.

- [ ] **Step 5.2 — Implementation:** mirror `events.ts` pattern (atomic-write JSONL + JSON document). The Message shape is `{ ts: string; dir: "in" | "out"; text: string; via: Platform; draft_id?: string }`.

- [ ] **Step 5.3 — Commit:**

```
git add packages/persona/src/platform-thread.ts packages/persona/tests/platform-thread.test.ts
git commit -m "feat(phase-3): per-platform chat.jsonl + state.json with TDD"
```

---

## Task 6 — Facts schema v2 (TDD — parser + conflict-resolution policy)

**Files:**

- Create: `packages/persona/src/facts.ts`, `packages/persona/tests/facts.test.ts`

The hardest "data" task in Phase 3. facts.md uses a **structured markdown** format (per Memory sub-spec D5a):

```markdown
<!-- facts.md schema v2 -->

# Facts — @user447

## family

- **wife pregnant, due July** [active]
  - confidence: stated
  - first observed: msg #28 (2026-04-22) — _"my wife is pregnant btw, due july"_
  - mode: volunteered
  - confirmations: msg #34, #45, #50 (3x)
  - last validated: 2026-05-02T14:00Z
```

The module exposes:

- `parseFacts(md: string): Fact[]` — parser that handles the structured format
- `renderFacts(personId: PersonId, facts: Fact[]): string` — generates the v2 markdown
- `applyConflictPolicy(existing: Fact[], incoming: Fact[]): FactDelta` — applies the rules from D5d (stated/stated → operator-required, stated/inferred → drop new, etc.)

- [ ] **Step 6.1 — TDD test plan:** parser round-trips known v2 markdown; rejects malformed input gracefully; conflict policy table-driven (one test per row of D5d's resolution table); banlist filter rejects facts containing manipulation phrases (`lonely`, `vulnerable`, `gullible`, `willing to pay`, etc.).

- [ ] **Step 6.2 — Implementation:** lift the conflict-resolution table from the Memory sub-spec § 7.1 directly. Banlist as a const array. The parser is the meaty bit — write it line-by-line with regex anchors; reject input that doesn't match the pattern (don't silently skip).

- [ ] **Step 6.3 — Commit:**

```
git add packages/persona/src/facts.ts packages/persona/tests/facts.test.ts
git commit -m "feat(phase-3): facts.md v2 parse/render + conflict policy + banlist"
```

---

## Task 7 — Per-person record CRUD (TDD)

**Files:**

- Create: `packages/persona/src/people.ts`, `packages/persona/tests/people.test.ts`

Owns the per-person directory: identities.json, facts.md, likes.md, dislikes.md, boundaries.md, timeline.md.

facts.md uses `facts.ts` (Task 6). likes/dislikes/boundaries/timeline use the **two-section AUTO/OPERATOR pattern** already established in Phase 2 (`<!-- BEGIN AUTO -->...<!-- END AUTO --><!-- BEGIN OPERATOR -->...<!-- END OPERATOR -->`).

Public API:

- `createPersonRecord(name, personId, identities)` — initialize all the files with empty templates
- `readPersonRecord(name, personId): Promise<PersonRecord>` — bundle of all files
- `addFact / updateFactStatus / supersedeFact` — facts.md mutations (delegate to facts.ts)
- `appendLikesAuto / appendDislikesAuto / appendBoundariesAuto / appendTimelineAuto` — write to AUTO blocks (deferred until Generation lands; in Phase 3 these are stubs)
- `editOperatorBlock(file, content)` — operator-typed content into the OPERATOR block of any of the four

- [ ] **Step 7.1 — TDD covering:** create writes all 6 files; read returns the bundle; addFact appends + re-renders facts.md; OPERATOR block survives multiple AUTO writes (byte-for-byte preservation, same test pattern as Memory sub-spec §6.2 invariant).

- [ ] **Step 7.2 — Implementation.**

- [ ] **Step 7.3 — Commit:**

```
git add packages/persona/src/people.ts packages/persona/tests/people.test.ts
git commit -m "feat(phase-3): per-person record CRUD (facts + 4 two-section files)"
```

---

## Task 8 — `loadContext` (TDD)

**Files:**

- Create: `packages/persona/src/load-context.ts`, `packages/persona/tests/load-context.test.ts`

Builds the `ContextBundle` for generation per Memory sub-spec D4 (fixed window + reactivation rule). In Phase 3, no Generation consumes it — but the implementation lands so Phase 5.5 picks it up directly.

Bundle composition:

- person facts (full)
- person likes/dislikes/boundaries/timeline tail (5 entries normal, 15 on reactivation)
- platform state for the (platform, handle) being addressed
- last 10 messages from that platform's chat.jsonl
- reactivation_mode: true if `last_seen > 7 days`

- [ ] **Step 8.1 — TDD:** assemble a bundle for a known (person, platform, handle) state; verify reactivation_mode toggle at the 7-day boundary.

- [ ] **Step 8.2 — Implementation.**

- [ ] **Step 8.3 — Commit:**

```
git add packages/persona/src/load-context.ts packages/persona/tests/load-context.test.ts
git commit -m "feat(phase-3): loadContext bundle assembly with reactivation rule"
```

---

## Task 9 — Validator (deterministic, TDD)

**Files:**

- Create: `packages/persona/src/validator.ts`, `packages/persona/tests/validator.test.ts`

Per Memory sub-spec D5c, the validator scans the last 20 messages of `chat.jsonl` and:

- Marks confirmations (incrementing `confirmations[]`) when a message references an active fact's value or key
- Detects contradictions (same `k`, different `v`) — surfaces them to a return value (Phase 3 returns to caller; Phase 4 wires to HIL)
- Marks `aging` when `last_validated > 30d` AND `confirmations.length === 0`
- Writes a `validator_log.jsonl` row per run

Triggers in Phase 3: manual via API call + on-message via `appendMessage` hook. (30-min cron waits for Phase 4 Orchestrator.)

- [ ] **Step 9.1 — TDD:** confirmations bump correctly; contradictions surfaced; aging flagged at 30-day boundary; log row written.

- [ ] **Step 9.2 — Implementation.**

- [ ] **Step 9.3 — Commit:**

```
git add packages/persona/src/validator.ts packages/persona/tests/validator.test.ts
git commit -m "feat(phase-3): deterministic validator (manual + on-message) with TDD"
```

---

## Task 10 — Manual person merge (TDD)

**Files:**

- Create: `packages/persona/src/merge.ts`, `packages/persona/tests/merge.test.ts`

Per Memory sub-spec D7. The 13-step algorithm:

1. Validate plan (operator-confirmed conflicts have resolutions)
2. Acquire queue lock for the avatar
3. Merge facts via `applyConflictPolicy` + auto-resolve level
4. Merge likes/dislikes/boundaries/timeline (AUTO blocks dedup, OPERATOR blocks concat)
5. Merge dont_do/do_more — _deferred_; placeholder
6. Concat trace_log/validator_log, sort by ts
7. Update identity_map.jsonl: rewrite all loser → survivor; update SQLite cache
8. Update survivor's identities.json
9. Move loser's directory to `people/_merged/<loser>_into_<survivor>_<ts>/`
10. Append to `merges.jsonl` audit log
11. Release lock

Auto-resolve levels (D7 amendment):

- **Strict** — never auto-resolve; every conflict goes to operator
- **Default** — normalization-equality + subset/superset
- **Aggressive** — + abbreviation expansion + stated-supersedes-inferred-with-same-semantic

- [ ] **Step 10.1 — TDD:** happy-path merge (no conflicts, default level); merge with conflicts surfaced; auto-resolve in default mode collapses subset; archive folder created; identity_map updated; SQLite cache reflects the new mappings; undo within 7 days restores the loser folder.

- [ ] **Step 10.2 — Implementation.**

- [ ] **Step 10.3 — Commit:**

```
git add packages/persona/src/merge.ts packages/persona/tests/merge.test.ts
git commit -m "feat(phase-3): manual 13-step person-merge with auto-resolve + 7-day undo"
```

---

## Task 11 — Schema migrations + recovery (TDD)

**Files:**

- Create: `packages/persona/src/migrations.ts`, `packages/persona/src/repair.ts`, `packages/persona/tests/repair.test.ts`

`migrations.ts` exports `parseSchemaHeader(content)`, `migrateFile(path, fromVersion, toVersion)`. Phase 3 ships v1→v2 migration for facts.md (legacy free-text → structured v2; if no facts to migrate, just rewrite the header).

`repair.ts` exports `verifyConsistency(avatarId?)` — rebuilds SQLite identity_index from disk if drift; deletes `people/_merged/` archives older than 7 days; runs schema migrations on stale files; reports orphans.

- [ ] **Step 11.1 — TDD:** facts.md v1 → v2 migration round-trip; identity_index rebuild after deleting the SQLite db file; old \_merged archive cleanup at 7-day threshold.

- [ ] **Step 11.2 — Implementation.**

- [ ] **Step 11.3 — Commit:**

```
git add packages/persona/src/migrations.ts packages/persona/src/repair.ts packages/persona/tests/repair.test.ts
git commit -m "feat(phase-3): schema migrations + verifyConsistency repair"
```

---

## Task 12 — `@personae/persona` exports + context.md updates

- [ ] **Step 12.1 — Update `index.ts`:** re-export the 8 new modules.
- [ ] **Step 12.2 — Update `context.md` files** (package + src + tests) to list the new modules + tests.
- [ ] **Step 12.3 — Commit:**

```
git add packages/persona/src/index.ts packages/persona/src/context.md packages/persona/context.md packages/persona/tests/context.md
git commit -m "chore(phase-3): re-export new persona modules + context.md updates"
```

---

## Task 13 — Backend routes for people / identity / threads / merge / validate

**Files:**

- Create: `apps/server/src/routes/{people,identity,threads,merge,validate}.ts`
- Modify: `apps/server/src/routes/context.md`
- Modify: `apps/server/src/index.ts` (mount new sub-routes; call `repair.verifyConsistency` on startup)
- Create: `apps/server/tests/routes-people.test.ts`

Surfaces (per the Phase 2 mounting pattern that uses a parent `:name/*` middleware to set `c.var.avatarName`):

- `POST/GET /avatars/:name/people` — create / list persons
- `GET/PATCH /avatars/:name/people/:personId` — read / update (display_name, notes)
- `POST /avatars/:name/people/:personId/identities` — link a (platform, handle); `DELETE /avatars/:name/people/:personId/identities/:platform/:handle` — unlink
- `GET/POST /avatars/:name/people/:personId/facts` — list / add manual fact
- `PATCH /avatars/:name/people/:personId/facts/:factKey` — update fact (e.g. flip status to superseded manually)
- `GET/PUT /avatars/:name/people/:personId/{likes,dislikes,boundaries,timeline}` — read / replace (operator block)
- `GET /avatars/:name/identity_map` — view the canonical map
- `GET /avatars/:name/identity/lookup?platform=X&handle=Y` — resolve
- `GET /avatars/:name/platforms/:platform/:handle/messages` — read chat tail (with `?n=10`)
- `POST /avatars/:name/platforms/:platform/:handle/messages` — append a message (testing back-fill)
- `GET /avatars/:name/platforms/:platform/:handle/state` — read platform state
- `POST /avatars/:name/people/:personId/validate` — manual validator trigger
- `POST /avatars/:name/merges` — preview a merge (returns conflict list); `POST /avatars/:name/merges/commit` — commit the merge with operator's conflict resolutions; `POST /avatars/:name/merges/:mergeId/undo` — undo within 7 days

- [ ] **Step 13.1 — Implement each route file.** Reuse the per-avatar middleware pattern from Phase 2's index.ts. Validate inputs with zod. Return appropriate status codes.

- [ ] **Step 13.2 — Update `apps/server/src/index.ts`** to mount new sub-routes AND call `repair.verifyConsistency()` once after `initDb()` completes. The verify call shouldn't crash startup if it finds issues — it logs and surfaces them.

- [ ] **Step 13.3 — Integration tests.** `routes-people.test.ts` covers happy paths for create/read/list, identity linking, fact CRUD, validator manual trigger. (Merge routes are integration-tested in Task 14 to keep this one tractable.)

- [ ] **Step 13.4 — Commit:**

```
git add apps/server/src/routes/ apps/server/src/index.ts apps/server/tests/routes-people.test.ts
git commit -m "feat(phase-3): backend routes for people/identity/threads/merge/validate"
```

---

## Task 14 — Merge integration tests

**Files:**

- Create: `apps/server/tests/routes-merge.test.ts`

Covers end-to-end merge flow: preview returns conflicts, commit with resolutions executes the 13-step algorithm, archive folder appears under `_merged/`, identity_map reflects new mapping, undo within 7 days restores the loser. Larger test file (~150 LOC).

- [ ] **Step 14.1 — Write tests, run, verify all pass.**
- [ ] **Step 14.2 — Commit:**

```
git add apps/server/tests/routes-merge.test.ts
git commit -m "test(phase-3): integration tests for merge preview/commit/undo"
```

---

## Task 15 — Frontend api.ts additions

**Files:**

- Modify: `apps/web/src/lib/api.ts`

Add ~20 typed methods following the existing pattern (`req(...)` for JSON, raw fetch for DELETE):

- `listPeople(avatarName)`
- `createPerson(avatarName, { platform, handle, display_name? })`
- `getPerson(avatarName, personId)`
- `patchPerson(avatarName, personId, patch)`
- `addPersonIdentity(avatarName, personId, { platform, handle })`
- `removePersonIdentity(avatarName, personId, platform, handle)`
- `listFacts(avatarName, personId)`
- `addFact(avatarName, personId, { k, v, confidence, evidence })`
- `patchFactStatus(avatarName, personId, factKey, status)`
- `getPersonFile(avatarName, personId, "likes" | "dislikes" | "boundaries" | "timeline")`
- `putPersonFile(avatarName, personId, file, content)`
- `getIdentityMap(avatarName)`
- `lookupIdentity(avatarName, platform, handle)`
- `getThread(avatarName, platform, handle, n?)`
- `appendThreadMessage(avatarName, platform, handle, msg)`
- `getThreadState(avatarName, platform, handle)`
- `validatePerson(avatarName, personId)`
- `previewMerge(avatarName, survivor, loser)`
- `commitMerge(avatarName, plan)`
- `undoMerge(avatarName, mergeId)`

- [ ] **Step 15.1 — Add the methods.**
- [ ] **Step 15.2 — Commit:**

```
git add apps/web/src/lib/api.ts
git commit -m "feat(phase-3): api wrapper additions for people/identity/threads/merge/validate"
```

---

## Task 16 — Reusable UI primitives

**Files:**

- Create: `apps/web/src/components/two-section-editor.tsx` (reusable editor for likes/dislikes/boundaries/timeline)
- Create: `apps/web/src/components/facts-editor.tsx`
- Create: `apps/web/src/components/identity-map-view.tsx`
- Create: `apps/web/src/components/thread-viewer.tsx` (read-only message list per (platform, handle))

Follow the patterns established in TimelineSection / MemorySection: list-based, dirty-tracking, save buttons, refetch on mutation, error inline.

- [ ] **Step 16.1 — Implement each.**
- [ ] **Step 16.2 — Update `components/context.md`.**
- [ ] **Step 16.3 — Commit:**

```
git add apps/web/src/components/
git commit -m "feat(phase-3): UI primitives (two-section, facts editor, identity map, thread viewer)"
```

---

## Task 17 — Person detail page (full route)

**Files:**

- Create: `apps/web/src/routes/person-detail.tsx`
- Modify: `apps/web/src/App.tsx` (add route)

Route: `/avatars/:name/people/:personId`. Tabbed layout per person:

- **Identity** — list of (platform, handle) pairs with add/remove
- **Facts** — facts.md v2 viewer + add/edit
- **Likes / Dislikes / Boundaries / Timeline** — two-section editors (operator block writable)
- **Threads** — list of platforms; click to view chat history per (platform, handle)
- **Validator log** — most recent validator runs

- [ ] **Step 17.1 — Implement the route.**
- [ ] **Step 17.2 — Wire into App.tsx.**
- [ ] **Step 17.3 — Commit:**

```
git add apps/web/src/routes/person-detail.tsx apps/web/src/App.tsx
git commit -m "feat(phase-3): person detail page with tabbed per-record workspace"
```

---

## Task 18 — People list section (avatar detail tab)

**Files:**

- Create: `apps/web/src/components/people-section.tsx`
- Modify: `apps/web/src/routes/avatar-detail.tsx` (add "People" tab)

People list shows: display_name (or first identity), msg_count, last_seen, badge for # of platforms. Click row → navigates to person detail. "Add person" button opens a small form (initial platform + handle + optional display_name).

Avatar detail's `TABS` array gains a `{ id: "people", label: "People" }` entry. Hash routing already supports it.

- [ ] **Step 18.1 — Implement people-section.**
- [ ] **Step 18.2 — Add People tab to avatar detail.**
- [ ] **Step 18.3 — Commit:**

```
git add apps/web/src/components/people-section.tsx apps/web/src/routes/avatar-detail.tsx apps/web/src/components/context.md
git commit -m "feat(phase-3): People tab in avatar detail + people-section component"
```

---

## Task 19 — Merge UI

**Files:**

- Create: `apps/web/src/components/merge-modal.tsx`

Modal triggered from People list (select two persons → "Merge"). Shows side-by-side diff per Memory sub-spec D7 mockup. Operator picks survivor; conflicts displayed inline; per-conflict choose A / choose B / choose neither (skip). On commit: calls `commitMerge`. On success: refetch + close.

- [ ] **Step 19.1 — Implement modal.**
- [ ] **Step 19.2 — Wire into people-section.**
- [ ] **Step 19.3 — Commit:**

```
git add apps/web/src/components/merge-modal.tsx apps/web/src/components/people-section.tsx apps/web/src/components/context.md
git commit -m "feat(phase-3): merge modal UI with side-by-side conflict resolver"
```

---

## Task 20 — End-to-end smoke + tag

- [ ] **Step 20.1 — Boot fresh server + web.**
- [ ] **Step 20.2 — Walk the full flow** via curl + browser:
  - Create avatar
  - POST `/avatars/Maya/people` with `{ platform: "instagram", handle: "@user447" }` → returns `prs_*`
  - Add a second identity (`@john_doe` on telegram) → identity_map shows both
  - Add a manual fact (job: software engineer, confidence: stated)
  - GET facts.md, verify v2 schema render
  - Append a chat message via API → validator runs (on-message trigger), confirms the fact
  - POST `/avatars/Maya/people/:id/validate` (manual) → validator log shows the run
  - Create a duplicate person (`@user447` already exists → idempotent return)
  - Create a different person (`@user_new`)
  - Preview merge of the two persons → returns conflicts
  - Commit merge with operator-resolved conflicts → archive folder appears under `_merged/`
  - Browser: open `/avatars/Maya`, navigate to People tab, click into person, see all records
  - Verify Phase 1 + 2 features still work (regression check)
- [ ] **Step 20.3 — Tag:**

```
git tag -a phase-3 -m "Phase 3: memory & identity (per-user / cross-platform)"
```

---

## Self-review

**Spec coverage:** Master Plan Phase 3 + Memory sub-spec § all-but-Trainer. Tasks 4-11 cover persona modules; Tasks 13-14 cover backend; Tasks 15-19 cover frontend; Task 20 verifies. Generation-dependent pieces (auto extractor, summarizer's Claude pass, Trainer) explicitly deferred to Phase 4/5.5 with rationale documented in this plan's intro. ✓

**Placeholder scan:** Tasks 5, 7, 8, 9, 10, 11 list the test plan + implementation pattern rather than inlining all code. Acceptable because each follows established patterns (events.ts shape, two-section markdown, atomic-write+queue) — implementer can crib. Tasks 13 and 16 list the public surface without inlining every route handler — also acceptable for the same reason. ✓

**Type consistency:** Phase 1+2 types (PersonId, Platform, atomic-write helper, two-section pattern) reused throughout. New types from Task 1 (Fact, FactDelta, IdentityMapEntry, ContextBundle, IdentitiesJson, MergeReport, AutoResolveLevel) referenced in Tasks 4-11, 13. ✓

---

## Execution

Plan complete. Two execution options:

1. **Subagent-Driven (recommended)** — same flow as Phases 1+2. Fresh subagent per task; review between.
2. **Inline** — execute tasks here using `superpowers:executing-plans`.

Estimated build: ~3 weeks single-dev, ~1.5 weeks with 3 subagents in parallel.

Which?
