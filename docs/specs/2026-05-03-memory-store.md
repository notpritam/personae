---
title: "@personae/memory — Memory Store sub-spec"
date: 2026-05-03
status: Draft (awaiting user review)
parent: docs/specs/2026-05-03-personae-parent-design.md
scope: |
  The Memory Store subsystem. Owns: identity resolution, per-platform chat history,
  per-person facts/likes/dislikes/boundaries/timeline, fact extraction, fact validation,
  cold summarization, manual person-merge, schema migrations, and recovery.
---

# @personae/memory — Memory Store

## 1. Purpose

Memory is the source of truth for everything the avatar knows about everyone it's ever interacted with. It owns the cross-platform identity layer, the per-platform chat history, and the per-person record (facts, likes, dislikes, boundaries, timeline). It also owns the four maintenance loops that keep that record honest: extractor (per-message), validator (30min + on-message + manual), cold summarizer (daily / 50-msg / manual), and the trainer's per-user write paths.

Memory does not generate text, drive platforms, or schedule actions. It exposes a contract for those (Generation, Platforms, Orchestrator) to read and write through.

## 2. Files this subsystem owns

### Per-avatar workspace

```
~/.personae/avatars/<avatar_name>/
├── identity_map.jsonl                  # canonical (platform, handle) → person_id mapping
├── lessons.md                           # cross-user lessons (written by Trainer, read by extractor/generator)
├── signals/
│   ├── approved.jsonl                   # one line per approved reply (positive signal)
│   ├── edits.jsonl                      # one line per operator edit (draft → final diff)
│   └── rejects.jsonl                    # one line per rejection (with reason)
├── platforms/
│   └── <platform>/<handle>/
│       ├── chat.jsonl                   # full message log, append-only
│       └── state.json                   # platform-specific state: last_seen, msg_count, current_mood, last_topic
└── people/
    ├── _merged/                         # archived loser folders from merges (7-day retention)
    │   └── <loser>_into_<survivor>_<ts>/
    └── <person_id>/
        ├── identities.json              # all (platform, handle) pairs for this person
        ├── facts.md                     # biographical facts (schema v2, see §6.1)
        ├── likes.md                     # engagement signals (two-section, see §6.2)
        ├── dislikes.md                  # disengagement signals (two-section)
        ├── boundaries.md                # explicit "don't touch" topics (two-section)
        ├── timeline.md                  # relationship arc (two-section)
        ├── dont_do.md                   # per-user negative memory (Trainer-written)
        ├── do_more.md                   # per-user positive patterns (Trainer-written)
        ├── trace_log.jsonl              # reasoning traces from Generation, with operator outcome
        └── validator_log.jsonl          # one line per Validator run
```

### SQLite tables owned by Memory

| Table | Purpose |
|---|---|
| `identity_index` | derived cache of `identity_map.jsonl` for fast forward + reverse lookup |
| `fan_index` | per-person summary cache for dashboard scans (last_seen, msg_count, current_mood, etc.) |
| `schema_migrations` | tracks file-format migration runs (file_pattern, from_version, to_version, ran_at) |

Memory does **not** own: `audit_log`, `scheduled_actions`, `hil_queue`, `cost_log` — those belong to Orchestrator / Generation.

### Files Memory does not write

- `persona.md`, `voice.md`, `flux.md` — owned by `@personae/persona`
- `merges.jsonl` (audit) — owned by Orchestrator/HIL
- Reasoning trace generation — produced by `@personae/generation`, written via Memory's `appendTrace()` API

## 3. Public API (full TypeScript)

```typescript
// @personae/memory/src/index.ts

// ─────────────────────────────────────────────────────────────────────
// Type exports (full types defined in @personae/types — sketched here for clarity)
// ─────────────────────────────────────────────────────────────────────

export type AvatarId = string;            // ULID
export type PersonId = string;            // ULID, prefixed "prs_"
export type Platform = "instagram" | "telegram" | "x" | "gmail" | "discord" | "playground";
export type Handle = string;              // platform-specific identifier (@user447, john@ex.com, etc.)

export interface Message {
  ts: string;                             // ISO-8601 UTC
  dir: "in" | "out";
  text: string;
  via: Platform;
  draft_id?: string;                      // links outgoing messages back to the draft in hil_queue
}

export interface Fact {
  k: "location" | "job" | "family" | "pets" | "hobbies" | "preferences";
  v: string;
  confidence: "stated" | "inferred" | "low";
  evidence: string;                       // quoted message text supporting this fact
  source_msg_id: string;
  added_at: string;                       // ISO-8601
  status: "active" | "superseded" | "aging";
  superseded_by?: string;                 // msg id of the contradicting message
  confirmations: string[];                // additional msg ids that confirmed this fact
  last_validated?: string;                // ISO-8601 of last validator run that touched this
  mode: "volunteered" | "asked" | "inferred-then-confirmed" | "inferred";
}

export interface FactDelta {
  add: Fact[];
  supersede: { fact_key: string; superseded_by: string }[];
  no_op: number;                          // count of duplicate-rejected facts
}

export interface ContextBundle {
  persona: { name: string; backstory: string; voice_rules: string; forbidden: string[] };
  person: {
    facts: string;                        // facts.md content
    likes: string;
    dislikes: string;
    boundaries: string;
    timeline_recent: string[];            // tail of timeline entries
    dont_do: string;
    state: { mood: string; last_topic: string; msg_count: number; last_seen: string };
  };
  platform_state: { last_seen: string; msg_count: number };
  recent_messages: Message[];             // tail of chat.jsonl (10 typical, 15 on reactivation)
  lessons_tail: string;                   // tail of avatars/<name>/lessons.md
  reactivation_mode: boolean;             // true if last_seen > 7 days
}

export interface ValidationResult {
  facts_checked: number;
  confirmations: number;
  contradictions: { fact: Fact; contradicting_msg: Message }[];
  aged: Fact[];
  used_claude: boolean;
}

export interface MergePlan {
  survivor: PersonId;
  loser: PersonId;
  conflicts: { k: string; survivor_value: string; loser_value: string; resolution: "auto-survivor" | "auto-loser" | "operator-required" }[];
  auto_resolved: { k: string; rule: string }[];
}

// ─────────────────────────────────────────────────────────────────────
// Identity
// ─────────────────────────────────────────────────────────────────────

export interface IdentityAPI {
  /** Forward lookup. Returns null if (platform, handle) not yet known. */
  resolveIdentity(avatarId: AvatarId, platform: Platform, handle: Handle): Promise<PersonId | null>;

  /** Create a new person record + identities.json + identity_map entry. */
  createPerson(avatarId: AvatarId, platform: Platform, handle: Handle): Promise<PersonId>;

  /** Reverse lookup. Returns all (platform, handle) pairs for this person. */
  identitiesOf(avatarId: AvatarId, personId: PersonId): Promise<Array<{ platform: Platform; handle: Handle; linked_at: string }>>;

  /** Operator-confirmed merge. Atomic. Always logs to merges.jsonl. */
  mergePersons(avatarId: AvatarId, plan: MergePlan): Promise<MergeResult>;

  /** Operator-confirmed undo within 7 days. Restores loser from `_merged/`. */
  undoMerge(avatarId: AvatarId, mergeId: string): Promise<void>;
}

// ─────────────────────────────────────────────────────────────────────
// Per-platform thread state + chat history
// ─────────────────────────────────────────────────────────────────────

export interface ThreadAPI {
  appendMessage(avatarId: AvatarId, platform: Platform, handle: Handle, msg: Message): Promise<void>;
  readChatTail(avatarId: AvatarId, platform: Platform, handle: Handle, n: number): Promise<Message[]>;
  readPlatformState(avatarId: AvatarId, platform: Platform, handle: Handle): Promise<PlatformState>;
  updatePlatformState(avatarId: AvatarId, platform: Platform, handle: Handle, patch: Partial<PlatformState>): Promise<void>;
}

// ─────────────────────────────────────────────────────────────────────
// Per-person record
// ─────────────────────────────────────────────────────────────────────

export interface PersonAPI {
  loadContext(avatarId: AvatarId, personId: PersonId, platform: Platform, handle: Handle): Promise<ContextBundle>;

  /** Write the AI's reasoning + reply outcome (for trace_log.jsonl). */
  appendTrace(avatarId: AvatarId, personId: PersonId, trace: ReasoningTrace): Promise<void>;

  /** Trainer entry point — writes to dont_do.md / do_more.md from operator signals. */
  applyTrainerLessons(avatarId: AvatarId, personId: PersonId, delta: LessonDelta): Promise<void>;
}

// ─────────────────────────────────────────────────────────────────────
// Maintenance loops
// ─────────────────────────────────────────────────────────────────────

export interface MaintenanceAPI {
  /** Extractor — called by Generator after each reply. Additive only, no deletes. */
  extractAndAppendFacts(avatarId: AvatarId, personId: PersonId, msg: Message, claudeOutput: { extracted_facts: Fact[] }): Promise<FactDelta>;

  /** Validator — runs on 30min interval, on every incoming message, and manually. */
  validateFacts(avatarId: AvatarId, personId: PersonId, trigger: "interval" | "on_message" | "manual"): Promise<ValidationResult>;

  /** Cold summarizer — runs daily OR after 50 new messages OR on manual. */
  summarizeDaily(avatarId: AvatarId, personId: PersonId, trigger: "daily" | "threshold" | "manual"): Promise<SummarizerResult>;
}

// ─────────────────────────────────────────────────────────────────────
// Health / migrations
// ─────────────────────────────────────────────────────────────────────

export interface HealthAPI {
  /** Run on backend startup. Detects identity_map ↔ SQLite cache drift, schema mismatches, orphan folders. */
  verifyConsistency(avatarId?: AvatarId): Promise<ConsistencyReport>;

  /** Run a forward-only schema migration if a file is at an older version. */
  migrateSchemas(avatarId: AvatarId): Promise<MigrationReport>;

  /** CLI entry point. Verbose by default. */
  repair(avatarId: AvatarId, options: { verbose: boolean; autoFix: boolean }): Promise<RepairReport>;
}

// Composite default export
export interface MemoryStore extends IdentityAPI, ThreadAPI, PersonAPI, MaintenanceAPI, HealthAPI {}
```

## 4. Concurrency model

**Decision 45 (queue + flock hybrid):**

- **In-process:** every write goes through a per-avatar `PQueue` with concurrency=1. Tasks within an avatar run sequentially; tasks across avatars run in parallel.
- **Cross-process:** every file write also acquires an exclusive advisory `flock` on the target file (or directory for multi-file ops like merge). Lock released after rename/append completes.
- **Atomic rename pattern** for full rewrites: write to `<file>.tmp`, fsync, `rename(<file>.tmp, <file>)`. POSIX rename is atomic on the same filesystem.
- **Append-only files** (`chat.jsonl`, `*_log.jsonl`, `signals/*.jsonl`): use `O_APPEND` writes. POSIX guarantees atomicity for writes < `PIPE_BUF` (~4KB) — every line we write fits.

```typescript
// Internal helper, not exported
async function enqueueWithFlock<T>(avatarId: AvatarId, lockPath: string, fn: () => Promise<T>): Promise<T> {
  return queues.get(avatarId).add(async () => {
    const fd = await flock.acquire(lockPath, "exclusive");
    try { return await fn(); }
    finally { await flock.release(fd); }
  });
}
```

Recovery on startup: if a `<file>.tmp` exists from a crashed write, delete it (the rename never happened, the original is intact).

## 5. Identity layer

### identity_map.jsonl on disk (canonical)

```jsonl
{"platform":"instagram","handle":"@user447","person_id":"prs_01HXY7K9...","linked_at":"2026-04-12T18:30:00Z"}
{"platform":"telegram","handle":"@john_doe","person_id":"prs_01HXY7K9...","linked_at":"2026-04-22T12:00:00Z"}
```

### identity_index in SQLite (derived cache)

```sql
CREATE TABLE identity_index (
  avatar_id  TEXT NOT NULL,
  platform   TEXT NOT NULL,
  handle     TEXT NOT NULL,
  person_id  TEXT NOT NULL,
  linked_at  TIMESTAMP NOT NULL,
  PRIMARY KEY (avatar_id, platform, handle)
);
CREATE INDEX idx_identity_person ON identity_index(avatar_id, person_id);
```

### Lookup procedure

1. Try SQLite index first (O(log n) by primary key).
2. Cache miss → fall back to file scan (rare, only happens after corruption).
3. On miss for new (platform, handle): return null. Caller (typically Orchestrator) decides whether to call `createPerson`.

### Person ID format

ULID, prefixed `prs_` for human readability. ULID gives:
- Sortable by creation time (lex sort = chronological)
- Compact (26 chars vs UUID's 36)
- URL-safe
- No central coordination required

## 6. Per-person markdown schemas

### 6.1 facts.md (schema v2)

```markdown
<!-- facts.md schema v2 -->
# Facts — @user447

## family

- **wife pregnant, due July** [active]
  - confidence:    stated
  - first observed: msg #28 (2026-04-22) — *"my wife is pregnant btw, due july"*
  - mode:          volunteered
  - confirmations: msg #34, #45, #50 (3x)
  - last validated: 2026-05-02T14:00Z

- ~~**single, no kids**~~ [superseded by msg #28]
  - mode: stated, single mention msg #2
```

**Parsing rules:**
- File starts with `<!-- facts.md schema vN -->`
- Categories are `## <k>` H2 headings
- Each fact is a `- **<v>** [<status>]` bullet
- Sub-bullets are metadata
- Strikethrough + `[superseded by ...]` indicates inactive facts (preserved for history)

**Validation rules** (when extractor or validator writes):
- `k` must be in the allowed enum (`location`/`job`/`family`/`pets`/`hobbies`/`preferences`)
- `v` ≤ 200 chars
- `evidence` is required and must quote actual chat text
- Banlist check on `v` (rejects `lonely`, `vulnerable`, `gullible`, `willing to pay`, etc.)

### 6.2 likes.md / dislikes.md / boundaries.md / timeline.md (two-section schema)

```markdown
<!-- likes.md schema v1 -->
<!-- last summarizer run: 2026-05-02T03:00Z -->
# Likes — @user447

<!-- BEGIN AUTO -->
## Auto-summarizer findings

- **morning vibes / sleepy aesthetic** — replied fast 4 of 5 times
  observed across msg #5, #18, #29, #40, #67
- **voice notes** — engaged 3 of 3 times sent
<!-- END AUTO -->

<!-- BEGIN OPERATOR -->
## Operator notes

(operator hand-edits go here; summarizer never touches this block)
<!-- END OPERATOR -->
```

**Parsing rules:**
- Required markers: `<!-- BEGIN AUTO -->...<!-- END AUTO -->`, `<!-- BEGIN OPERATOR -->...<!-- END OPERATOR -->`
- If markers missing or corrupted → summarizer falls back to "append-only" mode and surfaces a dashboard warning
- Summarizer rewrites only the AUTO block, atomic rename
- Operator block is sacred

### 6.3 dont_do.md / do_more.md (Trainer-written)

```markdown
<!-- dont_do.md schema v1 -->
# Don't do — with @user447

- **don't mention his pregnancy unprompted**
  source: rejection on draft 2026-04-25 ("can we not talk about the baby tonight")
- **avoid morning-energy when last_seen > 6h ago**
  source: pattern across 3 rejected drafts in week of 2026-04-20
```

Trainer appends here after operator rejections. Operator can edit/delete by hand.

### 6.4 timeline.md

Two-section like §6.2. Auto block contains chronologically ordered milestones; operator block contains operator-curated notes. Used for "reactivation mode" context (when `last_seen > 7 days`, last 15 entries get loaded into the prompt instead of last 5).

## 7. Internal flows

### 7.1 Extractor (called per reply generation)

Triggered by the Orchestrator after `Generation.generateReply()` returns. Inputs: incoming message, Claude's `extracted_facts` field.

```typescript
async function extractAndAppendFacts(avatarId, personId, msg, claudeOutput) {
  return enqueueWithFlock(avatarId, factsPath(personId), async () => {
    const existing = await parseFactsMd(personId);
    const delta = applyConflictPolicy(existing, claudeOutput.extracted_facts);
    if (delta.add.length === 0 && delta.supersede.length === 0) return delta;
    const next = renderFactsMd(applyDelta(existing, delta));
    await atomicRewrite(factsPath(personId), next);
    await updateFanIndexCache(avatarId, personId);
    return delta;
  });
}
```

The Claude prompt for extraction is locked in §6.1's validation rules. The post-processing banlist gives safety in depth — if Claude leaks a manipulation phrase, deterministic rejection drops it.

**Conflict policy** (decision 51):

| Existing | New | Resolution |
|---|---|---|
| stated | stated | Operator HIL conflict (write delta `kind:"operator-required"`) |
| stated | inferred | Drop new |
| inferred | stated | Replace; mark old superseded |
| inferred | inferred | Newer supersedes older |
| any | low | Drop new |

### 7.2 Validator (30min + on-message + manual)

Triggered by:
- `setInterval(validate, 30 * 60_000)` per avatar (decision 53)
- Orchestrator's inbox poller after each new incoming message
- Operator click in dashboard

```typescript
async function validateFacts(avatarId, personId, trigger) {
  return enqueueWithFlock(avatarId, factsPath(personId), async () => {
    const facts = await parseFactsMd(personId);
    const recent = await readChatTail(avatarId, /* all platforms */, 20);
    const result: ValidationResult = { facts_checked: 0, confirmations: 0, contradictions: [], aged: [], used_claude: false };

    for (const fact of facts.filter(f => f.status === "active")) {
      result.facts_checked++;
      const confirms = scanForConfirmation(fact, recent);
      if (confirms.length > 0) {
        fact.confirmations.push(...confirms.map(m => m.id));
        fact.last_validated = nowIso();
        result.confirmations++;
      }
      const contradiction = scanForContradiction(fact, recent);
      if (contradiction) {
        result.contradictions.push({ fact, contradicting_msg: contradiction });
        // Do NOT auto-resolve. Surface to HIL.
      }
      if (fact.last_validated && daysAgo(fact.last_validated) > 30 && fact.confirmations.length === 0) {
        fact.status = "aging";
        result.aged.push(fact);
      }
    }

    if (trigger === "manual") {
      // Optional Claude-augmented soft-consistency check
      result.used_claude = true;
      const softIssues = await askClaudeForSoftInconsistencies(facts, recent);
      // ... merge into result
    }

    await atomicRewrite(factsPath(personId), renderFactsMd(facts));
    await appendValidatorLog(personId, { ts: nowIso(), trigger, ...result });
    if (result.contradictions.length > 0) {
      await orchestrator.queueConflicts(avatarId, personId, result.contradictions);
    }
    return result;
  });
}
```

### 7.3 Cold summarizer (daily / 50-msg / manual)

Triggered by:
- `setInterval(checkAndSummarize, 60 * 60_000)` — checks if any avatar/user is due
- Per-user condition: `daysSince(last_summarizer_run) >= 1` OR `msgsSince(last_summarizer_run) >= 50`
- Operator click

```typescript
async function summarizeDaily(avatarId, personId, trigger) {
  return enqueueWithFlock(avatarId, dirPath(personId), async () => {
    const newMessages = await chatJsonlSince(avatarId, personId, getLastRun(personId));
    if (newMessages.length === 0 && trigger !== "manual") return;
    const existing = {
      likes: await readTwoSection(likesPath(personId)),
      dislikes: await readTwoSection(dislikesPath(personId)),
      timeline: await readTwoSection(timelinePath(personId)),
    };
    const facts = await readFile(factsPath(personId));

    const delta = await generation.distillSummary({
      newMessages, existing, facts,
    });

    // Apply only to AUTO blocks. OPERATOR blocks untouched.
    if (delta.likes) await rewriteAutoBlock(likesPath(personId), delta.likes);
    if (delta.dislikes) await rewriteAutoBlock(dislikesPath(personId), delta.dislikes);
    if (delta.timeline) await rewriteAutoBlock(timelinePath(personId), delta.timeline);

    await setLastRun(personId, nowIso());
    await appendSummarizerLog(personId, { ts: nowIso(), trigger, msgs_consumed: newMessages.length });
  });
}
```

`generation.distillSummary` is the Claude call. Returns a delta JSON. Memory applies it.

### 7.4 Manual person-merge (decision 54+55)

13-step algorithm covered in `docs/diagrams/019-memory-manual-merge.html`. Implementation:

```typescript
async function mergePersons(avatarId, plan: MergePlan) {
  return enqueueWithFlock(avatarId, mergeLockPath(avatarId, plan.survivor, plan.loser), async () => {
    // 1. Validate plan (operator-confirmed conflicts have resolutions)
    if (plan.conflicts.some(c => c.resolution === "operator-required" && !c.choice)) {
      throw new Error("All conflicts must be resolved before merging");
    }

    // 2. Merge facts (apply auto-resolve rules per operator's level: Strict / Default / Aggressive)
    const survivorFacts = await parseFactsMd(plan.survivor);
    const loserFacts = await parseFactsMd(plan.loser);
    const merged = mergeFactsWithAutoResolve(survivorFacts, loserFacts, plan, getAutoResolveLevel());
    await atomicRewrite(factsPath(plan.survivor), renderFactsMd(merged.facts));

    // 3. Merge two-section files (likes/dislikes/boundaries/timeline)
    for (const file of ["likes", "dislikes", "boundaries", "timeline"]) {
      const survivorTwo = await readTwoSection(/* ... */);
      const loserTwo = await readTwoSection(/* ... */);
      const merged = mergeTwoSection(survivorTwo, loserTwo); // dedupe AUTO; concat OPERATOR
      await atomicRewrite(/* ... */, renderTwoSection(merged));
    }

    // 4. Merge dont_do, do_more — additive
    // 5. Concat trace_log.jsonl + validator_log.jsonl, sort by ts

    // 6. Update identity_map.jsonl (rewrite all loser → survivor) + SQLite cache
    await rewriteIdentityMap(avatarId, plan.loser, plan.survivor);

    // 7. Update identities.json on survivor
    // 8. Move loser folder to people/_merged/<loser>_into_<survivor>_<ts>/
    await moveFolder(personDir(plan.loser), mergedArchivePath(plan.loser, plan.survivor, nowIso()));

    // 9. Append to merges.jsonl
    await appendMergeLog({
      ts: nowIso(),
      survivor: plan.survivor,
      loser: plan.loser,
      conflicts: plan.conflicts,
      auto_resolved: merged.auto_resolved,
    });

    return { mergeId: /* ts-based id */, merged };
  });
}
```

**Auto-resolve levels** (decision 55):

```typescript
function autoResolveSimple(survivor: string, loser: string, level: "strict" | "default" | "aggressive"): ResolvedValue | null {
  if (level === "strict") return null;

  // Default level
  const sNorm = normalize(survivor);
  const lNorm = normalize(loser);
  if (sNorm === lNorm) return { value: survivor, rule: "normalization-equality" };
  if (sNorm.includes(lNorm)) return { value: survivor, rule: "subset-survivor-more-specific" };
  if (lNorm.includes(sNorm)) return { value: loser, rule: "subset-loser-more-specific" };

  // Aggressive only beyond this point
  if (level !== "aggressive") return null;
  if (matchesAbbreviation(survivor, loser)) return { value: longerOf(survivor, loser), rule: "abbreviation-expansion" };
  // ... more aggressive rules
  return null;
}
```

### 7.5 Schema migrations (decision 56)

Each file format is versioned via header. Memory ships forward-only migrations.

```
@personae/memory/src/migrations/
  migrate_facts_v1_to_v2.ts
  migrate_likes_v1_to_v2.ts
  ...
```

On read of any markdown/jsonl file:

```typescript
async function readMigrated(path) {
  const content = await readFile(path);
  const declaredVersion = parseSchemaHeader(content);
  const targetVersion = CURRENT_VERSIONS[fileType(path)];
  if (declaredVersion < targetVersion) {
    const migrated = applyMigrationChain(content, declaredVersion, targetVersion);
    await atomicRewrite(path, migrated);
    await db.insert(schemaMigrations, { file_pattern: fileType(path), from_version: declaredVersion, to_version: targetVersion, ran_at: nowIso() });
    return migrated;
  }
  return content;
}
```

### 7.6 Recovery / repair (decision 57)

`verifyConsistency()` runs on backend startup. Checks:

1. **identity_map ↔ SQLite cache drift** — read both, compare. If mismatch, log warning and rebuild cache from file.
2. **identity_map ↔ people folders** — every person_id in identity_map should have a folder; every people/<id>/ folder should appear in identity_map.
3. **Schema versions** — every file's header should match `CURRENT_VERSIONS`. Run migrations as needed.
4. **Orphan check** — `people/_merged/` folders older than 7 days are auto-deleted.
5. **fan_index drift** — recompute from disk if SQLite cache mismatches.

Auto-fixes safe issues. Surfaces unsafe ones (orphan folders, missing identity_map entries, parse errors) to operator via dashboard alert.

CLI: `personae repair --verbose` runs the same with full output.

## 8. Edge cases

| Case | Handling |
|---|---|
| New (platform, handle) message — no person exists | `resolveIdentity()` returns null. Orchestrator calls `createPerson()` which generates new ULID, writes empty markdown files (with schema headers), inserts identity_map row. |
| Operator hand-edits `facts.md` while validator runs | flock blocks operator's write or vice versa. After release, validator may see stale state — gets fixed on next 30min run. |
| Backend crashes mid-merge | The `<file>.tmp` files are cleaned on startup. identity_map either fully old or fully new (atomic rename). The `_merged/` move is the last step — if it didn't happen, loser's folder is still in place. Operator re-runs merge if needed. |
| Two summarizer runs collide (manual + threshold) | Per-avatar PQueue serializes; second run sees empty `newMessages` and exits. |
| `chat.jsonl` grows huge (10k+ messages) | Validator scans only recent N=20. Summarizer scans only since last run. No full scans except in `repair`. |
| Markers in two-section file get corrupted by external editor | Summarizer falls back to "append-only" + dashboard warning ("repair-needed" surface). |
| Migration of an in-flight file | flock + queue prevent. Migration is part of read path, so any read on stale-version file triggers migration in same locked task. |
| Identity merge with one person who never existed in identity_map | Defensive check: both person_ids must have folders + map entries. If not, abort with error. |

## 9. Tests

Following `docs/CONVENTIONS.md` rule 4 and `docs/TESTING.md` 5-layer strategy. Coverage target: **90% lines, 85% branches** per `@personae/memory`.

### Unit (vitest, in-memory SQLite, fake fs)
- Identity resolve / create / merge happy paths and edge cases
- Concurrency: 100 parallel `appendMessage` → all 100 land in chat.jsonl in order
- Atomic rename: simulate crash mid-rename → next read sees old or new, never partial
- All four conflict resolution rules in §7.1
- Fact extraction prompt: feed canned Claude responses → assert `applyConflictPolicy` produces expected `FactDelta`
- Banlist post-processing: prompt that returns "user seems lonely" → fact rejected
- Validator confirmations / contradictions / aging
- Two-section parser: corrupted markers → falls back gracefully
- Migration v1 → v2 round-trip

### Integration (vitest + tmp directory + real SQLite)
- Full reply pipeline: incoming message → resolveIdentity → loadContext → extractAndAppendFacts → validateFacts on next tick → confirmation count incremented
- Manual merge: two persons with overlapping facts → merge with default auto-resolve → all expected files updated, `_merged/` archive intact
- Undo merge within 7 days → restore loser
- After 7 days → auto-cleanup removes `_merged/` archive
- Cold summarizer trigger: 50 messages logged → next interval check fires summarizer → likes.md AUTO block updated, OPERATOR block intact
- Recovery: delete db.sqlite → backend restart → `verifyConsistency` rebuilds identity_index from disk

### Golden (snapshot)
- Fact extraction prompt + canned Claude response → fact-rendered markdown matches snapshot
- Two-section file rewrite preserves OPERATOR block byte-for-byte across N rewrites
- Migration output for known v1 fixtures matches expected v2 output

### Edge / property
- Fuzz `appendMessage` with weird unicode / newlines → never breaks chat.jsonl parsability
- 1k random merge plans → `auto_resolved` rule always logged, never silent

## 10. What this sub-spec does *not* cover

- The Claude prompt for `distillSummary` and the trainer's `distillLessons` — those live in the Generation sub-spec since they're prompt engineering.
- The HIL conflict inbox UI — that's Orchestrator + Frontend.
- The `merges.jsonl` schema — owned by Orchestrator (audit log family).
- The `signals/*.jsonl` shapes — owned by Orchestrator (HIL records the operator action; Memory consumes it via the Trainer entry point).

## 11. Open questions for sub-spec sign-off

1. **Person ID prefix:** `prs_` confirmed? Or different? (e.g., `p_`, `pers_`, `id_`)
2. **30-day aging threshold for facts:** confirm 30 days is right, or should it be tunable per avatar? Different categories age differently (location is sticky; mood-related preferences age fast).
3. **`_merged/` retention:** 7 days confirmed? Or operator-tunable? Or never-cleanup default?
4. **Schema version header style:** HTML comment (`<!-- schema v2 -->`) for markdown, line comment (`// schema v1`) for JSON/JSONL — confirm or change?
5. **Anything in this sub-spec you want to change** before subagents start implementing against it?

## 12. Appendix — references

- Parent design: `docs/specs/2026-05-03-personae-parent-design.md` (decisions 1–43)
- Brainstorm log: `docs/BRAINSTORM_STATE.md` (decisions 44–57 with rationale)
- Diagrams 012–019: visual brainstorm artifacts saved to `docs/diagrams/`
- Conventions: `docs/CONVENTIONS.md` (the 6 rules + pre-commit pipeline)
- Testing strategy: `docs/TESTING.md` (5-layer approach + recording adapter pattern)
