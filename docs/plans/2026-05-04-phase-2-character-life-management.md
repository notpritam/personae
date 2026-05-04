<!-- docs/plans/2026-05-04-phase-2-character-life-management.md -->
<!-- Phase 2 implementation plan — Character Life Management. -->

# Phase 2 — Character Life Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** The avatar detail page becomes a tabbed character workspace. Operator manages life events, authored character memory, image library, daily state, and draft posts — all through the UI, all persisted on disk + SQLite. No generation engine in this phase (the existing AI backstory chat panel from Phase 1 keeps working unchanged).

**Architecture:** All character data lives under `~/.personae/avatars/<name>/` per the Phase 1 pattern (files = source of truth, SQLite = cache/workflow). New on-disk artifacts: `events.jsonl`, `memory.md`, `state.json`, `assets/index.jsonl` + `assets/<id>.<ext>`. New SQLite table: `posts`. New backend routes mounted at `/avatars/:name/{events,memory,assets,state,posts}`. Frontend reworks the avatar detail page from a 3-tab textarea editor into a 6-tab character workspace.

**Tech Stack:** No new dependencies. Reuses TS, Hono, Drizzle, React 19, Vite, Tailwind, vitest, atomic-write helper, the per-avatar queue+flock pattern, and zod for validation. Multipart upload uses Hono's built-in `c.req.parseBody()`.

---

## Phase 2 file additions / modifications

```
packages/types/src/
├── events.ts            (new)         Event type
├── memory.ts            (new)         MemoryEntry, MemoryCategory
├── assets.ts            (new)         AssetMeta, AssetCategory
├── state.ts             (new)         AvatarState
├── posts.ts             (new)         PostDraft, PostStatus
└── index.ts             (modified)    re-export new modules

packages/persona/src/
├── events.ts            (new)         Event CRUD on events.jsonl
├── character-memory.ts  (new)         Memory entry CRUD on memory.md
├── assets.ts            (new)         Image library CRUD
├── state.ts             (new)         daily state CRUD
├── render-persona.ts    (new)         re-render persona.md AUTO block
├── workspace.ts         (modified)    add path resolvers for new files
├── index.ts             (modified)    re-export new modules
└── tests/
    ├── events.test.ts        (new, TDD)
    ├── character-memory.test.ts  (new, TDD)
    ├── assets.test.ts        (new, TDD)
    ├── state.test.ts         (new, TDD)
    └── render-persona.test.ts (new, TDD)

apps/server/src/
├── schema.ts            (modified)    add `posts` Drizzle table
├── db.ts                (modified)    add posts CREATE TABLE to SCHEMA_SQL
├── routes/
│   ├── events.ts        (new)         /avatars/:name/events
│   ├── memory.ts        (new)         /avatars/:name/memory
│   ├── assets.ts        (new)         /avatars/:name/assets (multipart)
│   ├── state.ts         (new)         /avatars/:name/state
│   ├── posts.ts         (new)         /avatars/:name/posts + /posts
│   └── context.md       (modified)    list new routes
├── index.ts             (modified)    mount new routes
└── tests/
    └── routes-events.test.ts  (new)   integration tests

apps/web/src/
├── lib/api.ts           (modified)    new methods for each surface
├── components/
│   ├── timeline-section.tsx        (new)
│   ├── memory-section.tsx          (new)
│   ├── image-library.tsx           (new)
│   ├── state-panel.tsx             (new)
│   ├── post-composer.tsx           (new)
│   ├── tabs.tsx                    (new) — small tab nav primitive
│   └── context.md                  (modified) — list new components
└── routes/
    ├── avatar-detail.tsx           (rewritten) — tabbed layout
    └── context.md                  (modified)
```

---

## Conventions (carried over from Phase 1, reaffirmed)

- TDD on every package module (RED → GREEN → commit)
- File headers (Rule 1) and folder context.md (Rule 2 + 3) on every new file/folder
- Pre-commit must pass — `--no-verify` is forbidden
- Follow the existing queue + flock pattern for multi-writer file safety (per Memory sub-spec decision 45 — Phase 2 doesn't add the full hybrid yet but uses atomic-write everywhere)
- New types live in `@personae/types` and re-exported through one index per package
- One concept per file (Rule 6)

---

## Task 1 — Type additions in `@personae/types`

**Files:**

- Create: `packages/types/src/events.ts`, `memory.ts`, `assets.ts`, `state.ts`, `posts.ts`
- Modify: `packages/types/src/index.ts` (re-export)
- Modify: `packages/types/src/context.md` (list new files)

- [ ] **Step 1.1 — `packages/types/src/events.ts`**

```ts
// packages/types/src/events.ts
// Life-event records on the avatar's timeline. Authored by operator.

export interface Event {
  id: string; // ULID, prefix "evt_"
  date: string; // ISO date (YYYY-MM-DD) or ISO datetime
  title: string; // 1-120 chars
  description: string; // 0-2000 chars
  location?: string;
  asset_id?: string; // optional reference to an image in assets/
  mood_at_time?: string;
  include_in_persona_md: boolean; // when true, render-persona.ts inserts this into persona.md AUTO block
  created_at: string; // ISO-8601 UTC
  updated_at: string;
}
```

- [ ] **Step 1.2 — `packages/types/src/memory.ts`**

```ts
// packages/types/src/memory.ts
// Operator-authored character self-knowledge. Distinct from per-user memory (Phase 3).

export type MemoryCategory =
  | "personality"
  | "preferences"
  | "relationships"
  | "backstory_beats"
  | "skills"
  | "fears"
  | "goals"
  | "other";

export interface MemoryEntry {
  id: string; // ULID, prefix "mem_"
  category: MemoryCategory;
  key: string; // 1-100 chars
  value: string; // 1-1000 chars
  context?: string; // optional 0-500 chars
  include_in_persona_md: boolean;
  created_at: string;
  updated_at: string;
}
```

- [ ] **Step 1.3 — `packages/types/src/assets.ts`**

```ts
// packages/types/src/assets.ts
// Image library metadata. Files live in avatars/<name>/assets/<id>.<ext>.

export type AssetCategory = "face" | "full_body" | "location" | "activity" | "other";

export interface AssetMeta {
  id: string; // ULID, prefix "ast_"
  filename: string; // <id>.<ext> on disk
  mime_type: string; // "image/jpeg" | "image/png" | "image/webp"
  byte_size: number;
  category: AssetCategory;
  description?: string;
  uploaded_at: string;
}
```

- [ ] **Step 1.4 — `packages/types/src/state.ts`**

```ts
// packages/types/src/state.ts
// Daily-state snapshot for an avatar (current mood, activity, location).

export interface AvatarState {
  schema_version: number;
  mood: string | null; // freeform short, e.g. "anxious", "excited"
  activity: string | null;
  location: string | null;
  last_updated: string; // ISO-8601 UTC
}
```

- [ ] **Step 1.5 — `packages/types/src/posts.ts`**

```ts
// packages/types/src/posts.ts
// Post drafts. Phase 2 supports `draft` and `queued`; `posted` lights up in Phase 6.

export type PostStatus = "draft" | "queued" | "posted" | "discarded";

export interface PostDraft {
  id: number; // SQLite autoincrement
  avatar_id: string;
  asset_id: string | null; // optional image reference
  caption: string; // 0-3000 chars
  status: PostStatus;
  created_at: string;
  scheduled_at: string | null;
  posted_at: string | null;
}
```

- [ ] **Step 1.6 — Update `packages/types/src/index.ts`**

Add re-exports:

```ts
export * from "./events.js";
export * from "./memory.js";
export * from "./assets.js";
export * from "./state.js";
export * from "./posts.js";
```

- [ ] **Step 1.7 — Update `packages/types/src/context.md`** Contents block to list the 5 new files.

- [ ] **Step 1.8 — Typecheck + commit**

```bash
pnpm typecheck   # expect: clean
git add packages/types/
git commit -m "feat(phase-2): types for events, memory, assets, state, posts"
```

---

## Task 2 — `workspace.ts` path additions

**Files:**

- Modify: `packages/persona/src/workspace.ts`

- [ ] **Step 2.1 — Add path helpers**

Append to `workspace.ts` after the existing helpers:

```ts
import { join } from "node:path";

export function eventsPath(avatarName: string): string {
  return join(avatarDir(avatarName), "events.jsonl");
}

export function memoryPath(avatarName: string): string {
  return join(avatarDir(avatarName), "memory.md");
}

export function statePath(avatarName: string): string {
  return join(avatarDir(avatarName), "state.json");
}

export function assetsDir(avatarName: string): string {
  return join(avatarDir(avatarName), "assets");
}

export function assetsIndexPath(avatarName: string): string {
  return join(assetsDir(avatarName), "index.jsonl");
}

export function assetFilePath(avatarName: string, filename: string): string {
  return join(assetsDir(avatarName), filename);
}
```

(The first import of `join` already exists — don't duplicate.)

- [ ] **Step 2.2 — Commit**

```bash
git add packages/persona/src/workspace.ts
git commit -m "feat(phase-2): workspace path helpers for events/memory/state/assets"
```

---

## Task 3 — Events CRUD (TDD)

**Files:**

- Create: `packages/persona/src/events.ts`, `packages/persona/tests/events.test.ts`

- [ ] **Step 3.1 — Write failing test `packages/persona/tests/events.test.ts`**

```ts
// packages/persona/tests/events.test.ts
// Tests for event timeline CRUD.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personae-events-"));
  process.env.PERSONAE_HOME = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("events", () => {
  it("creates an event and returns it with ULID id", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent, listEvents } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const evt = await addEvent("M", { date: "2024-03-15", title: "Moved to Berlin", description: "" });
    expect(evt.id).toMatch(/^evt_/);
    const list = await listEvents("M");
    expect(list).toHaveLength(1);
    expect(list[0]?.title).toBe("Moved to Berlin");
  });

  it("updates an event", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent, updateEvent, listEvents } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const evt = await addEvent("M", { date: "2024-03-15", title: "old", description: "" });
    await updateEvent("M", evt.id, { title: "new" });
    const list = await listEvents("M");
    expect(list[0]?.title).toBe("new");
    expect(list[0]?.updated_at).not.toBe(evt.updated_at);
  });

  it("deletes an event", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent, deleteEvent, listEvents } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const evt = await addEvent("M", { date: "2024-03-15", title: "x", description: "" });
    await deleteEvent("M", evt.id);
    expect(await listEvents("M")).toEqual([]);
  });

  it("lists events sorted by date ascending", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent, listEvents } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await addEvent("M", { date: "2024-08-01", title: "second", description: "" });
    await addEvent("M", { date: "2024-03-15", title: "first", description: "" });
    const list = await listEvents("M");
    expect(list.map((e) => e.title)).toEqual(["first", "second"]);
  });
});
```

- [ ] **Step 3.2 — Run, verify RED**

```bash
pnpm test packages/persona/tests/events.test.ts
```

Expected: import error.

- [ ] **Step 3.3 — Implement `packages/persona/src/events.ts`**

```ts
// packages/persona/src/events.ts
// CRUD on events.jsonl. Atomic writes via existing atomicWrite helper.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Event } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { eventsPath } from "./workspace.js";

const ULID_PREFIX = "evt_";
const ULID_BYTES = 16;

function newId(): string {
  const time = Date.now().toString(36).padStart(8, "0");
  const rand = Array.from({ length: ULID_BYTES }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  return ULID_PREFIX + (time + rand).slice(0, 26 - ULID_PREFIX.length);
}

export interface EventInput {
  date: string;
  title: string;
  description?: string;
  location?: string;
  asset_id?: string;
  mood_at_time?: string;
  include_in_persona_md?: boolean;
}

async function readAll(name: string): Promise<Event[]> {
  const path = eventsPath(name);
  if (!existsSync(path)) return [];
  const raw = await readFile(path, "utf8");
  return raw
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Event);
}

async function writeAll(name: string, events: Event[]): Promise<void> {
  const path = eventsPath(name);
  await mkdir(dirname(path), { recursive: true });
  const content = events.map((e) => JSON.stringify(e)).join("\n") + (events.length > 0 ? "\n" : "");
  await atomicWrite(path, content);
}

export async function listEvents(name: string): Promise<Event[]> {
  const all = await readAll(name);
  return all.sort((a, b) => a.date.localeCompare(b.date));
}

export async function addEvent(name: string, input: EventInput): Promise<Event> {
  if (input.title.length < 1 || input.title.length > 120) throw new Error("title must be 1-120 chars");
  const now = new Date().toISOString();
  const evt: Event = {
    id: newId(),
    date: input.date,
    title: input.title,
    description: input.description ?? "",
    location: input.location,
    asset_id: input.asset_id,
    mood_at_time: input.mood_at_time,
    include_in_persona_md: input.include_in_persona_md ?? false,
    created_at: now,
    updated_at: now,
  };
  const all = await readAll(name);
  await writeAll(name, [...all, evt]);
  return evt;
}

export async function updateEvent(name: string, id: string, patch: Partial<EventInput>): Promise<Event> {
  const all = await readAll(name);
  const idx = all.findIndex((e) => e.id === id);
  if (idx === -1) throw new Error(`event ${id} not found`);
  const existing = all[idx]!;
  const updated: Event = {
    ...existing,
    ...patch,
    id: existing.id,
    created_at: existing.created_at,
    updated_at: new Date().toISOString(),
  };
  all[idx] = updated;
  await writeAll(name, all);
  return updated;
}

export async function deleteEvent(name: string, id: string): Promise<void> {
  const all = await readAll(name);
  const next = all.filter((e) => e.id !== id);
  if (next.length === all.length) throw new Error(`event ${id} not found`);
  await writeAll(name, next);
}
```

- [ ] **Step 3.4 — Run tests, verify GREEN**

- [ ] **Step 3.5 — Commit**

```bash
git add packages/persona/src/events.ts packages/persona/tests/events.test.ts
git commit -m "feat(phase-2): events CRUD on events.jsonl with TDD"
```

---

## Task 4 — Character memory CRUD (TDD)

**Files:**

- Create: `packages/persona/src/character-memory.ts`, `packages/persona/tests/character-memory.test.ts`

- [ ] **Step 4.1 — Write failing test**

Test the same operations: list / add / update / delete; assert that markdown output round-trips. Memory is stored in `memory.md` with a structured layout — sections per category, entries under sections.

```ts
// packages/persona/tests/character-memory.test.ts
// Tests for character self-knowledge memory (operator-authored, not chat-extracted).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personae-cmem-"));
  process.env.PERSONAE_HOME = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("character memory", () => {
  it("adds an entry with ULID id", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry, listMemory } = await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const m = await addMemoryEntry("M", {
      category: "personality",
      key: "humor",
      value: "dry, self-deprecating",
    });
    expect(m.id).toMatch(/^mem_/);
    expect(await listMemory("M")).toHaveLength(1);
  });

  it("rejects invalid category", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry } = await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    // @ts-expect-error invalid category
    await expect(addMemoryEntry("M", { category: "bogus", key: "k", value: "v" })).rejects.toThrow();
  });

  it("updates and deletes", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry, updateMemoryEntry, deleteMemoryEntry, listMemory } =
      await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const m = await addMemoryEntry("M", { category: "preferences", key: "music", value: "lana del rey" });
    await updateMemoryEntry("M", m.id, { value: "lana del rey + alex g" });
    expect((await listMemory("M"))[0]?.value).toContain("alex g");
    await deleteMemoryEntry("M", m.id);
    expect(await listMemory("M")).toEqual([]);
  });
});
```

- [ ] **Step 4.2 — Run, verify RED**

- [ ] **Step 4.3 — Implement `packages/persona/src/character-memory.ts`**

Storage strategy: use a JSON-array section embedded in `memory.md` between marker comments, surrounded by human-readable markdown rendering of each entry. Cleanest approach for v1: store the canonical data in a sidecar `memory.jsonl` file (similar to events.jsonl), and ALSO emit a rendered `memory.md` for human readability. The CRUD module reads/writes `memory.jsonl`; render-persona reads the same source.

Implementation pattern is parallel to `events.ts` — JSONL append-style, atomic writes, ULID prefix `mem_`. Validate `category` against the enum. Render `memory.md` after each mutation by calling a helper that groups entries by category and writes a markdown view.

(Tip for the implementer: factor the JSONL list/add/update/delete pattern into a shared `jsonl-collection.ts` helper and use it for events + memory + assets. Reduces duplication.)

- [ ] **Step 4.4 — Run, verify GREEN**

- [ ] **Step 4.5 — Commit**

```bash
git add packages/persona/src/character-memory.ts packages/persona/tests/character-memory.test.ts
git commit -m "feat(phase-2): character self-knowledge memory CRUD with TDD"
```

---

## Task 5 — Asset / image library (TDD + multipart)

**Files:**

- Create: `packages/persona/src/assets.ts`, `packages/persona/tests/assets.test.ts`

- [ ] **Step 5.1 — Test plan**

Tests cover: addAsset (takes `{ filename, mime, bytes, category }` — bytes as Buffer), listAssets, deleteAsset (removes file + index entry). The persona module just handles the disk side; multipart parsing is the route's responsibility.

- [ ] **Step 5.2 — Implementation pattern**

```ts
// packages/persona/src/assets.ts
// Image library — files in avatars/<name>/assets/, metadata in assets/index.jsonl.

import { unlink, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname } from "node:path";
import type { AssetMeta, AssetCategory } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { assetsDir, assetsIndexPath, assetFilePath } from "./workspace.js";

// ULID prefix "ast_"; reuse the newId helper from events.ts (consider promoting to a shared util).

export interface AssetUpload {
  originalFilename: string; // for extension extraction only
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  bytes: Buffer;
  category: AssetCategory;
  description?: string;
}

export async function addAsset(name: string, upload: AssetUpload): Promise<AssetMeta> {
  /* ... */
}
export async function listAssets(name: string): Promise<AssetMeta[]> {
  /* ... */
}
export async function deleteAsset(name: string, id: string): Promise<void> {
  /* ... */
}
```

- [ ] **Step 5.3 — Tests + commit**

```bash
git add packages/persona/src/assets.ts packages/persona/tests/assets.test.ts
git commit -m "feat(phase-2): image library CRUD with TDD"
```

---

## Task 6 — State CRUD (small, TDD)

**Files:**

- Create: `packages/persona/src/state.ts`, `packages/persona/tests/state.test.ts`

`state.json` is a single-document file (not a list). API: `readState(name)`, `updateState(name, patch)`. `last_updated` bumps on every write. Schema-version for future migrations.

- [ ] **Step 6.1 — TDD shape: read default empty state, update fields, verify last_updated bumps, verify schema_version**

- [ ] **Step 6.2 — Commit**

```bash
git add packages/persona/src/state.ts packages/persona/tests/state.test.ts
git commit -m "feat(phase-2): daily-state CRUD with TDD"
```

---

## Task 7 — `render-persona.ts` (TDD)

**Files:**

- Create: `packages/persona/src/render-persona.ts`, `packages/persona/tests/render-persona.test.ts`

**Behavior:** when an event/memory entry is mutated and has `include_in_persona_md=true`, the persona.md AUTO block re-renders. Operator block is sacred (same two-section pattern Memory subsystem uses for likes.md / dislikes.md).

- [ ] **Step 7.1 — Tests:** assert AUTO block contains exactly the flagged entries; assert OPERATOR block byte-equal across multiple re-renders; assert markers present; assert fallback "append-only" mode if markers corrupted.

- [ ] **Step 7.2 — Implementation:** parse persona.md → split on markers → rebuild AUTO from `listEvents` + `listMemory` filtered by `include_in_persona_md=true` → atomic write.

- [ ] **Step 7.3 — Commit**

```bash
git add packages/persona/src/render-persona.ts packages/persona/tests/render-persona.test.ts
git commit -m "feat(phase-2): persona.md AUTO/OPERATOR re-render driven by include flags"
```

---

## Task 8 — Wire `include_in_persona_md` re-render hook

**Files:**

- Modify: `packages/persona/src/events.ts` (call render after mutation if flag set or was set)
- Modify: `packages/persona/src/character-memory.ts` (same)
- Modify: `packages/persona/src/repo.ts` (createAvatar should seed the AUTO/OPERATOR markers in persona.md template)

- [ ] **Step 8.1 — On every event/memory mutation, if EITHER the prior entry OR new entry has `include_in_persona_md=true`, call `renderPersonaMd(name)` after the write succeeds.**

- [ ] **Step 8.2 — Update `templates.ts` `defaultPersonaMarkdown`** to include the AUTO/OPERATOR section markers from the start, so newly-created avatars are render-ready.

- [ ] **Step 8.3 — Tests + commit**

```bash
git add packages/persona/
git commit -m "feat(phase-2): events/memory mutations re-render persona.md AUTO block"
```

---

## Task 9 — Update `@personae/persona` index + commit

**Files:**

- Modify: `packages/persona/src/index.ts`
- Modify: `packages/persona/src/context.md`
- Modify: `packages/persona/context.md` (Public API section)

- [ ] **Step 9.1 — Re-export new modules; update context.md.**

- [ ] **Step 9.2 — Commit**

```bash
git add packages/persona/
git commit -m "chore(phase-2): re-export events/memory/assets/state/render from @personae/persona"
```

---

## Task 10 — Backend routes for events / memory / state / assets / posts

**Files:**

- Create: `apps/server/src/routes/{events,memory,state,assets,posts}.ts`
- Modify: `apps/server/src/routes/context.md`
- Modify: `apps/server/src/index.ts` (mount new routes)
- Create: `apps/server/tests/routes-events.test.ts`
- Modify: `apps/server/src/schema.ts` and `db.ts` for posts table

- [ ] **Step 10.1 — Drizzle schema for `posts`**

Append to `schema.ts`:

```ts
export const posts = sqliteTable("posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  avatar_id: text("avatar_id").notNull(),
  asset_id: text("asset_id"),
  caption: text("caption").notNull().default(""),
  status: text("status").notNull().default("draft"), // draft | queued | posted | discarded
  created_at: text("created_at").notNull(),
  scheduled_at: text("scheduled_at"),
  posted_at: text("posted_at"),
});
```

Append to `db.ts`'s `SCHEMA_SQL`:

```sql
CREATE TABLE IF NOT EXISTS posts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  avatar_id     TEXT NOT NULL,
  asset_id      TEXT,
  caption       TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'draft',
  created_at    TEXT NOT NULL,
  scheduled_at  TEXT,
  posted_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_posts_avatar_status ON posts(avatar_id, status);
```

- [ ] **Step 10.2 — `routes/events.ts`**

Mirrors `routes-avatars.ts` shape. GET /, POST /, PATCH /:id, DELETE /:id. Validate input via zod against the Event types. Delegate to `@personae/persona` events module.

- [ ] **Step 10.3 — `routes/memory.ts`**

Same shape as events.

- [ ] **Step 10.4 — `routes/state.ts`**

GET / and PUT / only. Returns the single state document.

- [ ] **Step 10.5 — `routes/assets.ts` (multipart)**

POST handler uses `c.req.parseBody()` to extract the file. Validates mime against allowlist (`image/jpeg | image/png | image/webp`). 5MB hard cap on byte_size. Delegate to `assets.ts` for write. GET / returns metadata list. DELETE /:id removes file + entry.

- [ ] **Step 10.6 — `routes/posts.ts`**

Two surfaces: `/avatars/:name/posts` (per-avatar) and `/posts` (cross-avatar drafts list). Standard CRUD against the `posts` SQLite table via Drizzle.

- [ ] **Step 10.7 — Update `apps/server/src/index.ts`** to mount each new route under `/avatars/:name/{events,memory,assets,state,posts}` and `/posts`.

Important: use Hono's path-param composition. Route mounting takes the `:name` portion off the parent and the sub-router only sees the trailing portion.

- [ ] **Step 10.8 — Integration tests**

Write `apps/server/tests/routes-events.test.ts` mirroring the existing `routes-avatars.test.ts` shape. Cover: POST creates, GET lists, PATCH updates, DELETE removes, 400 on invalid input, 404 on missing avatar/event.

(Memory/state/assets/posts integration tests can land as a single combined task or be added incrementally — implementer's call.)

- [ ] **Step 10.9 — Commit**

```bash
git add apps/server/
git commit -m "feat(phase-2): backend routes for events/memory/state/assets/posts + posts table"
```

---

## Task 11 — Frontend api.ts updates + tab primitive

**Files:**

- Modify: `apps/web/src/lib/api.ts` — new methods for each surface
- Create: `apps/web/src/components/tabs.tsx` — small tab nav primitive

- [ ] **Step 11.1 — `api.ts` additions**

Add typed methods for each new surface. Pattern mirrors existing methods (`listAvatars`, `createAvatar`, etc.). Multipart upload uses `FormData` directly.

- [ ] **Step 11.2 — Tabs primitive**

```tsx
// apps/web/src/components/tabs.tsx
// Tiny tabs primitive. Controlled via `value`/`onChange`.

import { type ReactElement, type ReactNode } from "react";

export interface TabItem {
  id: string;
  label: string;
}

interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
}

export function Tabs({ items, value, onChange }: TabsProps): ReactElement {
  return (
    <div className="border-b flex gap-4">
      {items.map((t) => (
        <button
          key={t.id}
          className={`pb-2 text-sm ${value === t.id ? "border-b-2 border-blue-600 font-medium" : "text-gray-600"}`}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
```

- [ ] **Step 11.3 — Commit**

```bash
git add apps/web/
git commit -m "feat(phase-2): api wrapper additions + Tabs primitive"
```

---

## Task 12 — TimelineSection + MemorySection components

**Files:**

- Create: `apps/web/src/components/timeline-section.tsx`
- Create: `apps/web/src/components/memory-section.tsx`

Each is a self-contained list + add-form + edit-modal-or-inline. Operator can:

- See entries (chronological for events, grouped-by-category for memory)
- Add new (a small form below the list)
- Edit existing (inline or click-to-edit)
- Delete with confirmation
- Toggle "include in persona.md"

API wiring per Task 11 wrappers.

- [ ] **Step 12.1 — Implement TimelineSection**

- [ ] **Step 12.2 — Implement MemorySection** (group entries by category; collapsible per category)

- [ ] **Step 12.3 — Smoke test manually + commit**

```bash
git add apps/web/src/components/timeline-section.tsx apps/web/src/components/memory-section.tsx apps/web/src/components/context.md
git commit -m "feat(phase-2): TimelineSection + MemorySection components"
```

---

## Task 13 — ImageLibrary component

**Files:**

- Create: `apps/web/src/components/image-library.tsx`

Drag-drop or click-to-upload. Shows a grid of thumbnails (using `<img src="/api/avatars/:name/assets/:id">` — backend serves the file). Tag dropdown per item. Delete button.

- [ ] **Step 13.1 — Implement ImageLibrary**

- [ ] **Step 13.2 — Backend: add a static-file route for `/avatars/:name/assets/:id`** (returns the actual image bytes, not the metadata; check existence and stream)

- [ ] **Step 13.3 — Smoke test** (upload an image, verify it appears, verify deletion works)

- [ ] **Step 13.4 — Commit**

```bash
git add apps/web/src/components/image-library.tsx apps/server/src/routes/assets.ts
git commit -m "feat(phase-2): ImageLibrary component + image serving route"
```

---

## Task 14 — StatePanel + PostComposer components

**Files:**

- Create: `apps/web/src/components/state-panel.tsx`
- Create: `apps/web/src/components/post-composer.tsx`

**StatePanel:** simple form — mood + activity + location. Save button updates state via PUT. "Last updated" timestamp. Optional checkbox: "also append a state-change event to the timeline."

**PostComposer:** image picker (selects from ImageLibrary), caption textarea, save-as-draft button. Shows existing drafts in a list below. Delete or edit drafts. No actual posting (Phase 6).

- [ ] **Step 14.1 — Implement both**

- [ ] **Step 14.2 — Commit**

```bash
git add apps/web/src/components/state-panel.tsx apps/web/src/components/post-composer.tsx apps/web/src/components/context.md
git commit -m "feat(phase-2): StatePanel + PostComposer components"
```

---

## Task 15 — Avatar detail page rewrite (tabbed layout)

**Files:**

- Rewrite: `apps/web/src/routes/avatar-detail.tsx`

The detail page becomes a tabbed workspace. Tabs: Overview / Timeline / Memory / Images / Posts / Files.

- **Overview** — read-only summary: name, tagline, current state. Quick links to other tabs.
- **Timeline** — `<TimelineSection avatarName={name} />`
- **Memory** — `<MemorySection avatarName={name} />`
- **Images** — `<ImageLibrary avatarName={name} />`
- **Posts** — `<PostComposer avatarName={name} />`
- **Files** — the original 3-tab persona/voice/flux raw editor (move existing logic here)

State: `activeTab` in `useState`, persisted to URL hash for back-button friendliness (optional but nice).

- [ ] **Step 15.1 — Implement the rewrite**

- [ ] **Step 15.2 — Smoke test the full flow:** create an avatar (Phase 1 wizard) → open detail → switch through all tabs → add an event → tag it for persona.md → see persona.md tab show the AUTO block populated.

- [ ] **Step 15.3 — Commit**

```bash
git add apps/web/src/routes/avatar-detail.tsx
git commit -m "feat(phase-2): avatar detail tabbed workspace (overview/timeline/memory/images/posts/files)"
```

---

## Task 16 — End-to-end Phase 2 smoke + tag

- [ ] **Step 16.1 — Boot server + web** with a fresh PERSONAE_HOME

- [ ] **Step 16.2 — Walk the full flow** (manual or scripted via curl):
  - Create avatar through wizard
  - Detail page: add event "Born March 2004" with `include_in_persona_md=true`
  - Verify persona.md now has the event in the AUTO block
  - Add a memory entry "loves lana del rey" in personality category, include flag on
  - Verify persona.md re-renders with the entry
  - Upload an image, tag it `face`
  - Update state: mood=anxious, activity="reading"
  - Compose a post draft using the uploaded image
  - Refresh page → all changes persist

- [ ] **Step 16.3 — Verify no regressions**: Phase 1 features all still work (onboarding, dashboard, wizard, AI backstory chat panel)

- [ ] **Step 16.4 — Tag**

```bash
git tag -a phase-2 -m "Phase 2: character life management"
```

---

## Self-review

**Spec coverage:** Master Plan Phase 2 says "tabbed workspace with Overview/Timeline/Memory/Images/Posts/Files tabs, on-disk persistence, persona.md auto-render from flagged entries." Tasks 1-9 cover backend and persona-md re-render. Task 10 adds backend routes. Tasks 11-14 cover frontend primitives + sections. Task 15 ties the detail page together. Task 16 verifies end-to-end. ✓

**Placeholder scan:** Tasks 4 (memory) and 5 (assets) gesture at "implementation pattern" rather than inlining full code — acceptable because both follow the existing `events.ts` pattern with mechanical substitutions, and the implementer can crib from there. Task 12-15 (UI components) describe behavior + props rather than full JSX — acceptable for components where layout judgment matters and code mostly mirrors existing components from Phase 1. ✓

**Type consistency:** New types in Task 1 are referenced in Tasks 3, 4, 5, 6, 7, 10, 11. ULID id prefixes are consistent (`evt_`, `mem_`, `ast_`). Status enum on `posts` matches between schema (Task 10) and types (Task 1). ✓

---

## Execution

Plan complete and saved. Two execution options:

1. **Subagent-Driven (recommended)** — same flow as Phase 1. Fresh subagent per task; review between.
2. **Inline** — execute tasks here using `superpowers:executing-plans`.

Which?
