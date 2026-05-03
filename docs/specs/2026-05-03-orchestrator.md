---
title: "@personae/orchestrator — Orchestrator sub-spec"
date: 2026-05-03
status: Draft (awaiting user redline)
parent: docs/specs/2026-05-03-personae-parent-design.md
scope: |
  The Orchestrator subsystem. Owns: scheduler tick loop, scheduled_actions table,
  action dispatch table, HIL queue + lifecycle, kill switches, advisor invocation,
  trainer mechanics, signal logging, audit log writes, and recovery on startup.
---

# @personae/orchestrator — Orchestrator

## 1. Purpose

Orchestrator is the conductor. It owns *when* things happen — the cron tick that fires every 30 seconds, the dispatch table that routes actions to handlers, the HIL queue that holds drafts waiting for operator approval, the kill switches, and the recovery logic that makes the system crash-safe.

It calls into Memory and Generation; it does not generate content or store memory itself. It is the deterministic chassis on top of which the LLM-driven subsystems run, plus a single fuzzy-decision escape hatch (Advisor) for the things deterministic logic can't decide.

## 2. Files this subsystem owns

```
packages/orchestrator/
├── src/
│   ├── index.ts                       # public API
│   ├── tick.ts                        # the 30s cron loop
│   ├── claim.ts                       # atomic UPDATE...RETURNING
│   ├── dispatch.ts                    # type → handler routing
│   ├── handlers/
│   │   ├── cli-reply.ts
│   │   ├── cli-post-preview.ts
│   │   ├── validator-run.ts
│   │   ├── summarizer-run.ts
│   │   ├── trainer-run.ts
│   │   ├── advisor-call.ts
│   │   ├── maintenance-repair.ts
│   │   └── maintenance-cleanup.ts
│   ├── recurrence.ts                  # computeNextRun + missed-tick policy
│   ├── hil/
│   │   ├── queue.ts                   # CRUD on hil_queue table
│   │   ├── lifecycle.ts               # state transitions
│   │   └── expiry.ts                  # 7-day expiry sweeper
│   ├── retry.ts                       # action-level retry/backoff
│   ├── kill-switch.ts                 # pause/resume per-avatar + global
│   ├── advisor-triggers.ts            # rate limits + when-to-call rules
│   ├── trainer.ts                     # signal aggregation + invocation
│   ├── signals.ts                     # writers for approved/edits/rejects.jsonl
│   ├── recovery.ts                    # startup orphan reset + repair
│   ├── audit.ts                       # writes to audit_log
│   └── types.ts
├── tests/
│   └── ...
└── package.json
```

### SQLite tables owned by Orchestrator

| Table | Purpose |
|---|---|
| `scheduled_actions` | Time-based + event-triggered actions. Atomic claim via `UPDATE...RETURNING` |
| `hil_queue` | Pending operator approvals. Lifecycle states. 7-day expiry. |
| `audit_log` | Every meaningful operation with cost + latency + result |
| `advisor_calls` | Advisor invocation audit trail (input → decision → followed?) |
| `trainer_runs` | Per-avatar last_trainer_run_at + counts since last |

## 3. Public API

```typescript
// @personae/orchestrator/src/index.ts

export interface ScheduledAction {
  id: number;
  avatar_id: AvatarId;
  person_id: PersonId | null;
  type: ActionType;
  payload: unknown;
  next_run_at: string;
  state: "pending" | "claimed" | "running" | "done" | "failed" | "superseded";
  attempts: number;
  last_error: string | null;
  recurrence: Recurrence | null;
  created_at: string;
  updated_at: string;
}

export type ActionType =
  | "cli_reply"
  | "cli_post_preview"
  | "validator_run"
  | "summarizer_run"
  | "trainer_run"
  | "advisor_call"
  | "maintenance_repair"
  | "maintenance_cleanup";

export type Recurrence =
  | { kind: "every"; interval: "30min" | "1h" | "6h" | "24h" }
  | { kind: "daily_at"; time: string; tz: "avatar" | "system" }   // time = "HH:MM"
  | { kind: "manual_only" };

export interface HilQueueItem {
  id: number;
  avatar_id: AvatarId;
  person_id: PersonId | null;
  action_id: number;
  kind: "draft_review" | "conflict_resolution";
  state: "queued" | "in_review" | "approved" | "edited" | "skipped" | "voice_rule_failed" | "expired";
  draft_text: string | null;
  draft_image_path: string | null;
  draft_voice_path: string | null;
  reasoning: string | null;
  voice_violations: VoiceRulesViolation[] | null;
  conflict_payload: unknown | null;
  created_at: string;
  expires_at: string;
  resolved_at: string | null;
  resolution: string | null;
  operator_note: string | null;
  edited_text: string | null;
}

export interface Orchestrator {
  // ─── scheduler ──────────────────────────────────────────────────
  tick(): Promise<TickResult>;
  enqueueScheduledAction(input: ScheduledActionInput): Promise<number>;
  cancelScheduledAction(id: number): Promise<void>;

  // ─── HIL ────────────────────────────────────────────────────────
  hilApprove(itemId: number): Promise<void>;
  hilEdit(itemId: number, replacement: string, note?: string): Promise<void>;
  hilSkip(itemId: number, note?: string): Promise<void>;
  hilReject(itemId: number, reason: string): Promise<void>;
  hilList(filter: { state?: HilState; avatar_id?: AvatarId }): Promise<HilQueueItem[]>;

  // ─── kill switches ──────────────────────────────────────────────
  pauseAvatar(avatarId: AvatarId, reason: string): Promise<void>;
  resumeAvatar(avatarId: AvatarId): Promise<void>;
  pauseAll(reason: string): Promise<void>;
  resumeAll(): Promise<void>;
  isAvatarPaused(avatarId: AvatarId): Promise<boolean>;
  isGloballyPaused(): Promise<boolean>;

  // ─── advisor ────────────────────────────────────────────────────
  shouldInvokeAdvisor(question: AdvisorQuestion): Promise<boolean>;     // checks rate limits
  invokeAdvisor(question: AdvisorQuestion): Promise<AdvisorDecision>;

  // ─── recovery ───────────────────────────────────────────────────
  recoverOnStartup(): Promise<RecoveryReport>;
}
```

## 4. The tick loop (decisions 24, 53)

### 4.1 The tick

```typescript
async function tick(): Promise<TickResult> {
  if (await isGloballyPaused()) return { skipped: "global_pause" };

  const now = new Date().toISOString();

  // Atomic claim — UPDATE...RETURNING serializes via SQLite's row locks
  const claimed = await db.run(`
    UPDATE scheduled_actions
       SET state = 'claimed', updated_at = ?
     WHERE id IN (
       SELECT a.id
         FROM scheduled_actions a
         JOIN avatars av ON av.id = a.avatar_id
        WHERE a.state = 'pending'
          AND a.next_run_at <= ?
          AND av.paused = 0
        ORDER BY a.next_run_at ASC
        LIMIT 10
     )
     RETURNING *;
  `, [now, now]);

  // Run each claimed action — concurrency capped via per-avatar PQueue
  const results = await Promise.allSettled(
    claimed.map(action => runAction(action))
  );

  return { claimed: claimed.length, results };
}

setInterval(tick, 30_000);
tick();  // run once on startup
```

### 4.2 Per-avatar serialization

Multiple actions for the same avatar do not run concurrently. Each avatar's actions queue through a per-avatar `PQueue(concurrency=1)`. Cross-avatar parallelism preserved.

This is the same pattern Memory uses (decision 45). Orchestrator's queue and Memory's queue are separate primitives but follow the same per-avatar serialization principle.

### 4.3 runAction

```typescript
async function runAction(action: ScheduledAction): Promise<ActionResult> {
  const handler = HANDLERS[action.type];
  if (!handler) throw new Error(`Unknown action type: ${action.type}`);

  const start = Date.now();
  await db.run("UPDATE scheduled_actions SET state='running', updated_at=? WHERE id=?", [nowIso(), action.id]);

  try {
    const result = await handler(action, deps);
    const elapsedMs = Date.now() - start;

    await db.run("UPDATE scheduled_actions SET state='done', updated_at=? WHERE id=?", [nowIso(), action.id]);
    await audit.write({ avatar_id: action.avatar_id, op: action.type, result: "success", latency_ms: elapsedMs, cost_usd: result.cost?.usd });

    if (action.recurrence) await scheduleNextRun(action);

    return result;
  } catch (err) {
    return await handleActionFailure(action, err, Date.now() - start);
  }
}
```

### 4.4 Action-level retry (D4)

Distinct from Generation's call-level retry. After a handler throws (and it wasn't already converted to a HIL item by Generation), the Orchestrator decides whether to retry the whole action.

```typescript
const ACTION_RETRY = {
  maxAttempts: 3,
  backoffMs: [120_000, 600_000, 1_800_000],  // 2min, 10min, 30min
};

async function handleActionFailure(action: ScheduledAction, err: unknown, elapsedMs: number) {
  const nextAttempt = action.attempts + 1;

  if (isPermanent(err) || nextAttempt >= ACTION_RETRY.maxAttempts) {
    await db.run(`
      UPDATE scheduled_actions
         SET state='failed', last_error=?, attempts=?, updated_at=?
       WHERE id=?
    `, [String(err), nextAttempt, nowIso(), action.id]);
    await audit.write({ avatar_id: action.avatar_id, op: action.type, result: "failure", error: String(err), latency_ms: elapsedMs });
    await dashboardAlert(action.avatar_id, `Action ${action.type} (id ${action.id}) failed after ${nextAttempt} attempts`);
    return;
  }

  const delayMs = ACTION_RETRY.backoffMs[nextAttempt - 1];
  await db.run(`
    UPDATE scheduled_actions
       SET state='pending', last_error=?, attempts=?,
           next_run_at=datetime('now', ? || ' seconds'),
           updated_at=?
     WHERE id=?
  `, [String(err), nextAttempt, Math.floor(delayMs / 1000), nowIso(), action.id]);
}
```

### 4.5 Recurrence + missed-tick policy

Per decision 2 (recurrence model):

- **Recurring `every N` actions** that missed ticks during sleep: run once on resume, no backfill.
- **Recurring `daily_at` actions** that missed: run once on resume (so daily summaries don't go missing). Then schedule next normally.
- **Computation:** see `recurrence.ts` `computeNextRun(rec, lastRunAt, avatarTz)`.

## 5. The dispatch table (decisions 1, 2, 8 from D1)

```typescript
const HANDLERS: Record<ActionType, ActionHandler> = {
  cli_reply: handleCliReply,
  cli_post_preview: handleCliPostPreview,
  validator_run: handleValidatorRun,
  summarizer_run: handleSummarizerRun,
  trainer_run: handleTrainerRun,
  advisor_call: handleAdvisorCall,
  maintenance_repair: handleMaintenanceRepair,
  maintenance_cleanup: handleMaintenanceCleanup,
};

interface Deps {
  memory: MemoryStore;
  generation: Generator;
  disclosure: Disclosure;
  hil: HilQueue;
  audit: AuditLog;
  signals: SignalLogs;
}
```

Each handler signature: `(action: ScheduledAction, deps: Deps) => Promise<ActionResult>`. They are pure with respect to Deps — easy to test by passing fakes.

### 5.1 Example: cli_reply handler

```typescript
async function handleCliReply(action: ScheduledAction, deps: Deps): Promise<ActionResult> {
  const { avatarId, personId, platform, handle, incomingText } = action.payload as CliReplyPayload;

  // 1. Memory loads context
  const context = await deps.memory.loadContext(avatarId, personId, platform, handle);

  // 2. Generation produces reply
  let replyResult;
  try {
    replyResult = await deps.generation.generateReply({
      avatarId, personId, platform,
      context,
      incoming: { ts: nowIso(), dir: "in", text: incomingText, via: platform },
      reactivationMode: context.reactivation_mode,
    });
  } catch (err) {
    if (err instanceof VoiceRuleEscalation) {
      // queue for HIL with voice_rule_fail flag
      const item = await deps.hil.queue({
        avatar_id: avatarId, person_id: personId, action_id: action.id,
        kind: "draft_review", state: "voice_rule_failed",
        voice_violations: err.violations,
      });
      return { hilQueued: item.id };
    }
    throw err;
  }

  // 3. Disclosure (no-op for CLI replies in v1)
  const final = replyResult.text;

  // 4. HIL gate (default ON for v1)
  if (await isHilOn(avatarId)) {
    const item = await deps.hil.queue({
      avatar_id: avatarId, person_id: personId, action_id: action.id,
      kind: "draft_review", state: "queued",
      draft_text: final, reasoning: replyResult.reasoning,
    });
    return { hilQueued: item.id };
  }

  // 5. Direct send (for after operator graduates avatar to auto-send)
  await deps.memory.appendMessage(avatarId, platform, handle, {
    ts: nowIso(), dir: "out", text: final, via: platform, draft_id: String(action.id),
  });
  await deps.memory.extractAndAppendFacts(avatarId, personId, /* ... */);
  await deps.signals.appendApproved({
    ts: nowIso(), action_id: action.id, avatar_id: avatarId, person_id: personId,
    platform, draft_text: final, reasoning: replyResult.reasoning, cost_usd: replyResult.cost.usd,
  });

  return { sent: true, cost: replyResult.cost };
}
```

## 6. HIL queue (D3)

### 6.1 Schema

```sql
CREATE TABLE hil_queue (
  id              INTEGER PRIMARY KEY,
  avatar_id       TEXT NOT NULL,
  person_id       TEXT,                                  -- nullable for avatar-wide items
  action_id       INTEGER,                               -- references scheduled_actions
  kind            TEXT NOT NULL,                         -- "draft_review" | "conflict_resolution"
  state           TEXT NOT NULL DEFAULT 'queued',        -- queued | in_review | approved | edited | skipped | voice_rule_failed | expired
  draft_text      TEXT,                                  -- nullable for non-text drafts
  draft_image_path TEXT,
  draft_voice_path TEXT,
  reasoning       TEXT,                                  -- from Claude generateReply
  voice_violations JSON,                                 -- if state was voice_rule_failed
  conflict_payload JSON,                                 -- if kind="conflict_resolution"
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at      TIMESTAMP NOT NULL,                    -- created_at + 7 days
  resolved_at     TIMESTAMP,
  resolution      TEXT,                                  -- "approve" | "edit" | "skip" | "reject" | "expired"
  operator_note   TEXT,
  edited_text     TEXT,                                  -- if resolution="edit"
  reject_reason   TEXT
);
CREATE INDEX idx_hil_queued ON hil_queue(state, expires_at);
CREATE INDEX idx_hil_avatar ON hil_queue(avatar_id, state);
```

### 6.2 Lifecycle

```
queued (created by handler)
  ├─→ in_review  (operator opens it)
  │     ├─→ approved  (operator clicks Approve)
  │     ├─→ edited    (operator clicks Save edited)
  │     ├─→ skipped   (operator clicks Skip)
  │     └─→ rejected  (operator clicks Reject + reason)
  │
  ├─→ voice_rule_failed (created with this state by handler when Generation escalates)
  │     └─→ same operator branches as above
  │
  └─→ expired  (sweeper finds expires_at < now and resolves to expired)
```

### 6.3 Expiry sweeper

```typescript
async function expirySweep(): Promise<number> {
  const expired = await db.run(`
    UPDATE hil_queue
       SET state='expired', resolved_at=?, resolution='expired'
     WHERE state IN ('queued', 'in_review', 'voice_rule_failed')
       AND expires_at < ?
     RETURNING id;
  `, [nowIso(), nowIso()]);
  for (const item of expired) {
    await audit.write({ op: "hil_expire", result: "expired", meta: { item_id: item.id } });
  }
  return expired.length;
}
```

Runs on every tick (cheap query). Default expiry: 7 days. Operator-tunable via `config.hil_expiry_days`.

### 6.4 Resolution → side effects

| Resolution | Side effect |
|---|---|
| approved | Append to `signals/approved.jsonl`. For cli_reply: send to CLI consumer. For others: complete the parent action. |
| edited | Append to `signals/edits.jsonl` with `{original, edited}`. Send the edited version. |
| skipped | Append to `signals/edits.jsonl` (counts as light feedback). Mark parent action as skipped. |
| rejected | Append to `signals/rejects.jsonl` with `{draft, reason}`. Mark parent action failed (no retry — operator chose to kill). |
| expired | Append to `signals/rejects.jsonl` with `reason: "expired"`. Mark parent action failed. |

These signals feed the Trainer (decision 6 below).

## 7. Kill switches (D8)

### 7.1 Per-avatar pause

```typescript
async function pauseAvatar(avatarId: AvatarId, reason: string): Promise<void> {
  await db.run("UPDATE avatars SET paused=1, paused_at=?, pause_reason=? WHERE id=?", [nowIso(), reason, avatarId]);
  await audit.write({ avatar_id: avatarId, op: "pause", result: "success", meta: { reason } });
}
```

Effects:
- `tick()` excludes paused avatars (see SQL JOIN in §4.1)
- In-flight actions complete (drain). The current `runAction` keeps running.
- HIL items can still be reviewed but `hilApprove`/`hilEdit` for paused avatars throw `AvatarPausedError`. Operator must resume first.

### 7.2 Global pause

```typescript
async function pauseAll(reason: string): Promise<void> {
  await db.run("UPDATE config SET global_paused=1, global_paused_at=?, global_pause_reason=? WHERE id='singleton'");
  await audit.write({ op: "pause_all", result: "success", meta: { reason } });
}
```

Effects:
- Every `tick()` exits early after the global-paused check
- HIL approvals universally blocked
- No drain — in-flight actions complete, but no new claims happen

### 7.3 Resume

Just unsets the flag. Next tick resumes normally.

## 8. Advisor invocation (D5, D10 from Generation)

### 8.1 Trigger rules + rate limits

| Question kind | Trigger | Rate limit |
|---|---|---|
| `should_proactive_reach_out` | Daily at avatar wake time (from persona timezone) | 1/day/avatar |
| `resolve_fact_conflict` | Validator finds stated/stated conflict | 1/hour/avatar (advisor doesn't burn cost on noisy validator) |
| `extract_edit_pattern` | Operator edits 10 consecutive drafts | 1/day/avatar |

Implementation:

```typescript
async function shouldInvokeAdvisor(question: AdvisorQuestion): Promise<boolean> {
  const limit = ADVISOR_RATE_LIMITS[question.kind];
  const recent = await db.get(`
    SELECT COUNT(*) AS n FROM advisor_calls
     WHERE avatar_id=? AND kind=? AND ts > datetime('now', ?)
  `, [question.avatarId, question.kind, `-${limit.windowSec} seconds`]);
  return (recent?.n ?? 0) < limit.maxPerWindow;
}

async function invokeAdvisor(question: AdvisorQuestion): Promise<AdvisorDecision> {
  if (!await shouldInvokeAdvisor(question)) {
    throw new AdvisorRateLimited();
  }
  const decision = await generation.ask(question);
  await db.run(`
    INSERT INTO advisor_calls (avatar_id, kind, question_summary, decision, rationale, cost_usd, ts)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `, [question.avatarId, question.kind, summarize(question), JSON.stringify(decision.decision), decision.rationale, decision.cost.usd, nowIso()]);
  return decision;
}
```

### 8.2 advisor_calls schema

```sql
CREATE TABLE advisor_calls (
  id              INTEGER PRIMARY KEY,
  avatar_id       TEXT NOT NULL,
  kind            TEXT NOT NULL,
  question_summary TEXT NOT NULL,
  decision        JSON NOT NULL,
  rationale       TEXT NOT NULL,
  cost_usd        REAL NOT NULL,
  ts              TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  followed_by_operator INTEGER          -- nullable; 1 if operator went with the suggestion, 0 if not, null if not yet known
);
CREATE INDEX idx_advisor_avatar_kind ON advisor_calls(avatar_id, kind, ts DESC);
```

### 8.3 Where decisions surface

| Kind | UI surface |
|---|---|
| `should_proactive_reach_out` | Dashboard suggestion card — "advisor suggests messaging X today, click to schedule" |
| `resolve_fact_conflict` | HIL conflict inbox row — shows existing fact + new fact + advisor's preferred + rationale; operator decides |
| `extract_edit_pattern` | Dashboard notification — "advisor noticed pattern: <X>. Want to add as voice rule?" |

## 9. Trainer mechanics (D6)

### 9.1 When fired

Per decisions 38–42:
- N=20 approved replies (threshold)
- M=5 rejections (threshold, lower bar)
- K=10 edits (threshold)
- 30min fallback (decision 53)
- Manual operator click

When any threshold fires, code calls `enqueueScheduledAction({ type: "trainer_run", avatar_id })`. Scheduler picks it up on next tick. (Threshold counters live in SQLite; see §9.3.)

### 9.2 The trainer_run handler

```typescript
async function handleTrainerRun(action: ScheduledAction, deps: Deps): Promise<ActionResult> {
  const avatarId = action.avatar_id;
  const lastRun = await db.get("SELECT last_run_at FROM trainer_runs WHERE avatar_id=?", [avatarId]);
  const since = lastRun?.last_run_at ?? new Date(0).toISOString();

  // Aggregate signals since last run
  const approved = await deps.signals.readApproved(avatarId, since);
  const edits = await deps.signals.readEdits(avatarId, since);
  const rejects = await deps.signals.readRejects(avatarId, since);

  if (approved.length + edits.length + rejects.length === 0) {
    return { skipped: "no_signals" };
  }

  // Read existing per-user dont_do/do_more files
  const existing = await deps.memory.collectTrainerInputs(avatarId);

  // Distill via Generation
  const result = await deps.generation.distillLessons({
    avatarId,
    persona: existing.persona,
    voice: existing.voice,
    signals: { approved, edits, rejects },
    existing: { dontDoByPerson: existing.dontDo, doMoreByPerson: existing.doMore, lessons: existing.lessons },
  });

  // Apply via Memory
  for (const [personId, delta] of result.perUser) {
    await deps.memory.applyTrainerLessons(avatarId, personId, delta);
  }
  await deps.memory.applyAvatarLessons(avatarId, result.perAvatar);

  // Update last_run_at
  await db.run(`
    INSERT INTO trainer_runs (avatar_id, last_run_at, signals_consumed)
    VALUES (?, ?, ?)
    ON CONFLICT(avatar_id) DO UPDATE SET last_run_at=excluded.last_run_at, signals_consumed=excluded.signals_consumed
  `, [avatarId, nowIso(), approved.length + edits.length + rejects.length]);

  return { ok: true, cost: result.cost };
}
```

### 9.3 trainer_runs + threshold counters

```sql
CREATE TABLE trainer_runs (
  avatar_id        TEXT PRIMARY KEY,
  last_run_at      TIMESTAMP NOT NULL,
  signals_consumed INTEGER NOT NULL,
  next_due_at      TIMESTAMP                  -- 30min fallback
);
```

Counters are derived by querying signal logs since `last_run_at` (no separate counter table). On every signal append, code checks: if (counts since last_run_at exceed any threshold), enqueue a trainer_run. Cheap query (jsonl tail + line count).

## 10. Signal logs (D9)

### 10.1 File layout

```
~/.personae/avatars/<avatar_name>/signals/
├── approved.jsonl
├── edits.jsonl
└── rejects.jsonl
```

### 10.2 Schemas

```jsonl
// approved.jsonl
{"ts":"2026-05-03T14:00:00Z","action_id":42,"avatar_id":"avt_01...","person_id":"prs_01...","platform":"cli","draft_text":"heyy","reasoning":"casual greeting...","cost_usd":0.0064}

// edits.jsonl
{"ts":"...","action_id":42,"original":"heyy","edited":"hey","avatar_id":"avt_01...","person_id":"prs_01...","operator_note":"too short"}

// rejects.jsonl
{"ts":"...","action_id":42,"draft":"heyy","reason":"off-character","avatar_id":"avt_01...","person_id":"prs_01...","operator_note":"would never say this"}
```

### 10.3 Concurrency

Same queue + flock pattern as Memory writes (decision 45). Per-avatar PQueue serializes signal writes; flock protects against external editors.

## 11. Audit log (D10)

### 11.1 Schema

```sql
CREATE TABLE audit_log (
  id           INTEGER PRIMARY KEY,
  ts           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  avatar_id    TEXT,
  person_id    TEXT,
  op           TEXT NOT NULL,             -- "tick" | "claim" | action types | "hil_approve" | "advisor" | "pause" | etc.
  action_type  TEXT,                      -- when op is action-related
  result       TEXT NOT NULL,             -- "success" | "failure" | "skipped" | "expired"
  error        TEXT,
  cost_usd     REAL DEFAULT 0,
  latency_ms   INTEGER,
  meta         JSON
);
CREATE INDEX idx_audit_ts ON audit_log(ts DESC);
CREATE INDEX idx_audit_avatar ON audit_log(avatar_id, ts DESC);
CREATE INDEX idx_audit_op ON audit_log(op, ts DESC);
```

### 11.2 What gets logged

Every meaningful operation:
- Each tick (claimed count)
- Each runAction start + finish
- HIL state transitions (queue, in_review, approved/edited/skipped/rejected/expired)
- Advisor invocations
- Pause / resume
- Failures with error message
- Cost-bearing operations get cost_usd populated

### 11.3 Retention

Default 90 days. Operator-tunable via `config.audit_retention_days`. Pruned by `maintenance_cleanup` daily at 3am.

## 12. Recovery on startup

Per parent spec §5.2 + decision 24, on backend startup:

```typescript
async function recoverOnStartup(): Promise<RecoveryReport> {
  // 1. Reset orphaned claims (the in-flight rows from before crash)
  const orphans = await db.run(`
    UPDATE scheduled_actions
       SET state='pending', updated_at=?
     WHERE state IN ('claimed', 'running')
     RETURNING id, type, avatar_id;
  `, [nowIso()]);

  // 2. Sweep expired HIL items
  const expiredCount = await expirySweep();

  // 3. Verify Memory consistency (delegates to memory.verifyConsistency)
  const memoryReport = await memory.verifyConsistency();

  // 4. Audit log
  await audit.write({ op: "recovery", result: "success", meta: { orphans: orphans.length, expired_hil: expiredCount, memory: memoryReport } });

  return { orphans: orphans.length, expired_hil: expiredCount, memory: memoryReport };
}
```

`recoverOnStartup()` runs before the first `tick()` fires.

## 13. Edge cases

| Case | Handling |
|---|---|
| Action's avatar gets paused mid-run | Drain — current `runAction` completes. Subsequent actions for that avatar excluded from claim. |
| Action gets paused mid-HIL queue | HIL item stays in `queued`/`in_review` state. `hilApprove` etc throw `AvatarPausedError`. Operator must resume to act. |
| Backend crashes between `state='claimed'` and `state='running'` | Recovery resets to `pending`. Action retries on next tick. Idempotency relies on handlers being idempotent — see §14. |
| Recurring action's recurrence column gets corrupted | `computeNextRun` returns null, action becomes `manual_only`-equivalent. Dashboard alert. |
| Two backends running on the same workspace | flock on `~/.personae/.lock` at startup. Second backend exits with "another instance running." |
| HIL item exceeds expiry while being reviewed | `state='in_review'` items can still be acted on past expiry until next sweep — expiry only fires when state ∈ {queued, in_review, voice_rule_failed} AND expires_at < now. Operator gets a non-blocking "this item has expired" warning. |
| Trainer fires while another trainer is running for same avatar | Per-avatar PQueue serializes; second trainer waits for first to complete. |

## 14. Idempotency requirements on handlers

Each handler MUST be safe to retry. Concretely:
- Memory writes go through Memory's queue + flock + atomic-rename — re-running yields same final state
- Generation calls produce the same output for the same scenario (replay mode in tests; live mode varies but the *handler's behavior* doesn't double-write memory)
- Disclosure is a pure function
- No external side effects in v1 (no real platforms, no email send, no API calls outside generation)

## 15. Tests

Per `docs/CONVENTIONS.md` rule 4 + `docs/TESTING.md`. Coverage target: **90% lines, 85% branches**.

### 15.1 Unit
- Tick: with in-memory SQLite, schedule 5 due actions, run tick, assert all claimed and routed
- Atomic claim: 100 parallel ticks, ensure no action is claimed twice
- Recurrence: each `Recurrence` variant produces correct `next_run_at` for known `lastRunAt + tz`
- Action retry: 3 transient failures → action marks failed; permanent failure → no retry
- HIL lifecycle: state machine transitions all paths
- Expiry sweeper: items past `expires_at` get marked
- Kill switch: paused avatar's actions excluded from claim
- Advisor rate limit: enforces N-per-window correctly

### 15.2 Integration
- Full cli_reply pipeline with fake adapters: incoming → Memory load → Generation reply → HIL queue → operator approve → Memory append + signal write
- Recovery: kill backend mid-running action, restart, verify orphan reset and re-run
- Trainer end-to-end: 20 approved + 5 rejected accumulated, threshold fires, distillLessons called, Memory updated

### 15.3 Edge / property
- Random sequence of 100 schedule/cancel/pause/resume operations → state remains consistent
- 10k scheduled_actions rows → claim performance stays under 50ms

## 16. What this sub-spec does *not* cover

- The Claude prompt for distillLessons / Advisor — Generation sub-spec
- Memory write paths — Memory sub-spec
- Voice rules check — Generation sub-spec (handler catches `VoiceRuleEscalation` and queues HIL)
- The CLI test runner UI — `apps/cli` package, separate
- Dashboard frontend — `apps/web` package, separate

## 17. Open questions for sub-spec sign-off

1. **Action-level retry attempts and backoff** — 3 attempts at 2/10/30 minutes. Confirm or override.
2. **HIL expiry default** — 7 days. Or tighter (3) / looser (30)? Operator-tunable in either case.
3. **Audit log retention** — 90 days. Operator-tunable. Defaults reasonable?
4. **Advisor rate limits** — `should_proactive_reach_out` 1/day, `resolve_fact_conflict` 1/hour, `extract_edit_pattern` 1/day. Adjust?
5. **Tick interval** — 30s. Consider 15s for snappier maintenance? Or 60s for less DB churn?
6. **Anything in this sub-spec to change** before subagents start.

## 18. Appendix

- Parent design: `docs/specs/2026-05-03-personae-parent-design.md`
- Memory sub-spec: `docs/specs/2026-05-03-memory-store.md`
- Generation sub-spec: `docs/specs/2026-05-03-generation.md`
- Brainstorm log: `docs/BRAINSTORM_STATE.md` (Orchestrator decisions still being added inline)
- Diagrams: `docs/diagrams/004-scheduler-runtime.html`, `005-architecture-overview.html`, others
- Conventions: `docs/CONVENTIONS.md`
- Testing strategy: `docs/TESTING.md`
