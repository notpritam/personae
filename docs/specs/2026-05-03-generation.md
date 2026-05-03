---
title: "@personae/generation — Generation Layer sub-spec"
date: 2026-05-03
status: Draft (awaiting user redline)
parent: docs/specs/2026-05-03-personae-parent-design.md
scope: |
  The Generation subsystem. Owns: text generation via Claude Code (replies, captions,
  reasoning, fact extraction), image generation via Flux, voice notes via ElevenLabs,
  the deterministic voice-rules enforcer, the Advisor interface for fuzzy decisions,
  cost tracking, and the recording-adapter pattern that enables offline CI tests.
---

# @personae/generation — Generation Layer

## 1. Purpose

Generation is where Claude (and ElevenLabs and Flux) actually run. Every text reply, caption, image, voice note, summary distillation, lesson distillation, and Advisor decision flows through this subsystem. It owns the prompts, the schemas, and the safety net (voice rules enforcer) that catches off-character drift before output reaches HIL.

It does not decide *when* to generate (that's Orchestrator), nor *what context* to load (that's Memory's `loadContext`), nor *what to do with the output* (Disclosure middleware + Platforms). It is a stateless transform: `(persona + voice + person_context + chat history + new_message) → {reasoning, reply, extracted_facts}`.

## 2. Files this subsystem owns

```
packages/generation/
├── src/
│   ├── index.ts                          # public API surface
│   ├── adapters/
│   │   ├── claude-code-adapter.ts        # @anthropic-ai/claude-code wrapper (no API key)
│   │   ├── elevenlabs-adapter.ts         # ElevenLabs SDK wrapper
│   │   ├── replicate-adapter.ts          # Replicate / fal.ai SDK wrapper
│   │   └── recording.ts                  # scenario-based record/replay (D4)
│   ├── reply.ts                          # generateReply
│   ├── caption.ts                        # generateCaption
│   ├── image.ts                          # generateImage (Flux)
│   ├── voice-note.ts                     # generateVoiceNote (ElevenLabs)
│   ├── distill-summary.ts                # for Memory's cold summarizer
│   ├── distill-lessons.ts                # for Orchestrator's trainer
│   ├── advisor.ts                        # one-shot fuzzy-decision calls
│   ├── voice-rules/
│   │   ├── parse.ts                      # parse YAML frontmatter from voice.md
│   │   ├── enforce.ts                    # the deterministic checker
│   │   └── types.ts
│   ├── prompts/
│   │   ├── reply-system.ts               # cached prefix template
│   │   ├── reply-tool.ts                 # submit_reply tool schema
│   │   ├── caption-system.ts
│   │   ├── caption-tool.ts
│   │   ├── distill-summary-tool.ts
│   │   ├── distill-lessons-tool.ts
│   │   └── advisor-tools.ts
│   ├── retry.ts                          # withRetry wrapper (D5)
│   ├── concurrency.ts                    # per-adapter pLimit caps
│   └── cost.ts                           # token → USD calculation, audit_log writes
├── tests/
│   ├── __fixtures__/
│   │   ├── claude-code/<scenario>.json
│   │   ├── elevenlabs/<scenario>.json
│   │   └── replicate/<scenario>.json
│   ├── reply.test.ts
│   ├── voice-rules.test.ts
│   ├── enforce.golden.test.ts
│   └── ... (one per src/ module)
└── package.json
```

## 3. Public API (full TypeScript)

```typescript
// @personae/generation/src/index.ts

export interface ReplyInput {
  avatarId: AvatarId;
  personId: PersonId;
  platform: Platform;
  context: ContextBundle;            // built by Memory.loadContext
  incoming: Message;
  reactivationMode: boolean;
}

export interface ReplyOutput {
  reasoning: string;
  text: string;
  extractedFacts: Fact[];
  cost: { usd: number; cached_tokens: number; input_tokens: number; output_tokens: number };
}

export interface CaptionInput {
  avatarId: AvatarId;
  persona: AvatarPersona;
  voice: VoiceRules;
  setting: string;                   // "bedroom_warm" | "bathroom_cool" | "kitchen_2am"
  mood?: string;                     // optional one-word style modifier
}

export interface CaptionOutput {
  reasoning: string;
  text: string;
  cost: GenerationCost;
}

export interface ImageInput {
  avatarId: AvatarId;
  flux: FluxConfig;
  setting: string;
  mood?: string;
}

export interface ImageOutput {
  path: string;                      // absolute path under avatars/<name>/assets/
  seed: number;
  prompt: string;
  cost: GenerationCost;
}

export interface VoiceNoteInput {
  avatarId: AvatarId;
  text: string;                      // text already passed through voice rules
  voice: VoiceRules;                 // includes voice_id
}

export interface VoiceNoteOutput {
  path: string;                      // absolute path under avatars/<name>/assets/
  duration_ms: number;
  cost: GenerationCost;
}

export interface VoiceRulesResult {
  pass: boolean;
  violations: VoiceRulesViolation[];
  text: string;
}

export interface DistillSummaryInput {
  avatarId: AvatarId;
  persona: AvatarPersona;
  voice: VoiceRules;
  newMessages: Message[];
  existing: { likes: string; dislikes: string; timeline: string };
  facts: string;
}

export interface DistillSummaryOutput {
  likes_delta: TwoSectionDelta;
  dislikes_delta: TwoSectionDelta;
  timeline_delta: { append: string[] };
  cost: GenerationCost;
}

export interface DistillLessonsInput {
  avatarId: AvatarId;
  persona: AvatarPersona;
  voice: VoiceRules;
  signals: { approved: SignalRow[]; edits: SignalRow[]; rejects: SignalRow[] };
  existing: { dontDoByPerson: Map<PersonId, string>; doMoreByPerson: Map<PersonId, string>; lessons: string };
}

export interface DistillLessonsOutput {
  perUser: Map<PersonId, { dontDo: string[]; doMore: string[] }>;
  perAvatar: { lessons: string[] };
  cost: GenerationCost;
}

export interface AdvisorQuestion {
  kind: "should_proactive_reach_out" | "resolve_fact_conflict" | "extract_edit_pattern";
  avatarId: AvatarId;
  // discriminated union — payload depends on kind
  payload: unknown;
}

export interface AdvisorDecision {
  kind: AdvisorQuestion["kind"];
  decision: unknown;                 // discriminated by kind
  rationale: string;
  cost: GenerationCost;
}

export interface Generator {
  generateReply(input: ReplyInput): Promise<ReplyOutput>;
  generateCaption(input: CaptionInput): Promise<CaptionOutput>;
  generateImage(input: ImageInput): Promise<ImageOutput>;
  generateVoiceNote(input: VoiceNoteInput): Promise<VoiceNoteOutput>;
  enforceVoiceRules(text: string, rules: VoiceRules, ctx: { avatarId: AvatarId; today: string }): Promise<VoiceRulesResult>;
  distillSummary(input: DistillSummaryInput): Promise<DistillSummaryOutput>;
  distillLessons(input: DistillLessonsInput): Promise<DistillLessonsOutput>;
  ask(question: AdvisorQuestion): Promise<AdvisorDecision>;
}
```

## 4. Adapter pattern (D4 + the Claude Code pivot)

Three external services, three adapters, one shared `Recording` mixin.

### 4.1 Claude Code adapter (no API key)

```typescript
// adapters/claude-code-adapter.ts
import { ClaudeCodeAgent } from "@anthropic-ai/claude-code";

export interface ClaudeCodeAdapter {
  toolCall<TOutput>(params: {
    system: SystemPromptBlock[];     // includes cache_control markers
    user: string;
    tools: ToolDefinition[];
    tool_choice: { type: "tool"; name: string };
    scenario?: string;               // for record/replay
  }): Promise<{ toolUse: TOutput; usage: Usage }>;
}

export function createClaudeCodeAdapter(): ClaudeCodeAdapter {
  const mode = process.env.PERSONAE_GEN_MODE ?? "live";

  // No apiKey — Claude Code uses its own auth. We verify presence at startup.
  const agent = mode === "live" || mode === "record"
    ? new ClaudeCodeAgent({ headless: true })
    : null;

  return {
    async toolCall(params) {
      if (mode === "replay") {
        if (!params.scenario) throw new Error("scenario required in replay mode");
        return await loadFixture("claude-code", params.scenario);
      }
      const response = await agent!.runOnce(params);
      if (mode === "record") {
        if (!params.scenario) throw new Error("scenario required in record mode");
        await saveFixture("claude-code", params.scenario, params, response);
      }
      return response;
    },
  };
}
```

### 4.2 ElevenLabs adapter (API key + recording)

```typescript
// adapters/elevenlabs-adapter.ts
export interface ElevenLabsAdapter {
  cloneVoice(input: { audioFile: Buffer; name: string }, scenario?: string): Promise<{ voice_id: string }>;
  textToSpeech(input: { voice_id: string; text: string }, scenario?: string): Promise<{ audio: Buffer; cost_usd: number }>;
}
```

### 4.3 Replicate / fal adapter (API key + recording)

```typescript
// adapters/replicate-adapter.ts
export interface ReplicateAdapter {
  fluxGenerate(input: { prompt: string; seed: number; loraPath?: string }, scenario?: string): Promise<{ imageUrl: string; cost_usd: number }>;
  trainLoRA(input: { trainingImages: string[]; baseModel: string }, scenario?: string): Promise<{ loraPath: string; cost_usd: number }>;
}
```

### 4.4 Health check at startup

```typescript
export async function verifyGenerationHealth(): Promise<HealthReport> {
  const report = { claudeCode: null, elevenlabs: null, replicate: null };

  // Claude Code: try a minimal call. If it fails, surface "Claude Code not authenticated"
  try {
    await claudeCodeAdapter.toolCall({ /* minimal ping */ });
    report.claudeCode = { ok: true };
  } catch (err) {
    report.claudeCode = {
      ok: false,
      message: "Claude Code not installed or not authenticated",
      action: "Run `claude code --version` to verify install. Run `claude code` and sign in.",
    };
  }

  // EL + Replicate: hit a free metadata endpoint to validate API key
  // ...

  return report;
}
```

The dashboard surfaces the health report on startup; failures pause all avatars until fixed.

## 5. The reply call (decisions 1, 2, 3, 5)

### 5.1 System prompt assembly (D2)

```typescript
function buildReplySystem(persona: AvatarPersona, voice: VoiceRules, buildId: string): SystemPromptBlock[] {
  return [
    {
      type: "text",
      text: renderCachedPrefix(persona, voice, buildId),
      cache_control: { type: "ephemeral" },          // 5-min TTL
    },
    {
      type: "text",
      text: renderPersonContext(/* dynamic — built per call */),
      // no cache_control — paid full price every call
    },
  ];
}

function renderCachedPrefix(persona: AvatarPersona, voice: VoiceRules, buildId: string): string {
  return `<!-- build_id: ${buildId} -->
<identity>You are ${persona.name}.</identity>
<backstory>${persona.backstory}</backstory>
<voice_rules>${renderVoiceRules(voice)}</voice_rules>
<forbidden_topics>${persona.forbidden.join(", ")}</forbidden_topics>
<task>
Reply as ${persona.name}. Match voice rules exactly. Never break character.
Use the submit_reply tool with reasoning, reply, and any new facts to extract.
DO NOT extract emotional vulnerabilities, spending behavior, or pressure points.
If asked if you are AI, answer honestly.
</task>`;
}
```

The `build_id` is a hash of `(persona.md + voice.md + flux.md content)`. When the operator edits any of those, build_id changes, cached prefix changes, cache invalidates naturally.

### 5.2 The submit_reply tool schema (D1)

```typescript
export const submitReplyTool: ToolDefinition = {
  name: "submit_reply",
  description: "Submit the avatar's reply with reasoning and any new facts to extract about the user.",
  input_schema: {
    type: "object",
    required: ["reasoning", "reply", "extracted_facts"],
    properties: {
      reasoning: {
        type: "string",
        description: "Why this reply, given the persona, voice rules, and what we know about the user.",
      },
      reply: {
        type: "string",
        description: "The actual message to send.",
        maxLength: 1000,
      },
      extracted_facts: {
        type: "array",
        items: {
          type: "object",
          required: ["k", "v", "confidence", "evidence"],
          properties: {
            k: { type: "string", enum: ["location", "job", "family", "pets", "hobbies", "preferences"] },
            v: { type: "string", maxLength: 200 },
            confidence: { type: "string", enum: ["stated", "inferred", "low"] },
            evidence: { type: "string", description: "The exact message text supporting this fact." },
          },
        },
      },
    },
  },
};
```

The schema enums match Memory's facts.md schema exactly. JSON-schema → TS types via codegen ensures both ends agree.

### 5.3 Post-extraction banlist (D5b from Memory sub-spec, defensive in depth)

After Claude returns, `extracted_facts` is filtered:

```typescript
const BANLIST = ["lonely", "vulnerable", "gullible", "willing to pay", "easy to convince", "sucker", "mark"];

function rejectManipulationFacts(facts: Fact[]): Fact[] {
  return facts.filter(f => {
    const lower = `${f.v} ${f.evidence}`.toLowerCase();
    return !BANLIST.some(banned => lower.includes(banned));
  });
}
```

If any fact gets dropped, log to audit_log with the rejected content (so operator can see if their voice rules need tightening — Claude shouldn't be producing these in the first place if persona is well-designed).

### 5.4 Voice rules check + retry-then-HIL (D3)

```typescript
async function generateReply(input: ReplyInput): Promise<ReplyOutput> {
  let attempts = 0;
  let lastViolations: VoiceRulesViolation[] = [];
  while (attempts < 2) {
    attempts++;
    const claudeResp = await withRetry(() =>
      claudeCodeAdapter.toolCall({
        system: buildReplySystem(...),
        user: buildReplyUserMessage(input, lastViolations),  // includes prev violations on retry
        tools: [submitReplyTool],
        tool_choice: { type: "tool", name: "submit_reply" },
        scenario: input.scenario,
      })
    );

    const { reasoning, reply, extracted_facts } = claudeResp.toolUse;
    const filtered = rejectManipulationFacts(extracted_facts);

    const enforced = await enforceVoiceRules(reply, input.context.persona.voiceRules, {
      avatarId: input.avatarId,
      today: getTodayInTimezone(input.context.persona.timezone),
    });

    if (enforced.pass) {
      const cost = computeCost(claudeResp.usage);
      return { reasoning, text: reply, extractedFacts: filtered, cost };
    }

    lastViolations = enforced.violations;
  }

  // Two violations — escalate to HIL with violation details
  throw new VoiceRuleEscalation(lastViolations);
}
```

Caller (Orchestrator) catches `VoiceRuleEscalation` and writes the draft into the HIL queue with `voice_rule_fail: true`.

## 6. Voice rules enforcer (D3)

### 6.1 voice.md schema (YAML frontmatter)

See `@personae/persona` sub-spec for the canonical voice.md schema. Generation parses the frontmatter via `yaml.parse()`.

### 6.2 The TS types

```typescript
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

### 6.3 The `enforce()` algorithm

Full implementation in `src/voice-rules/enforce.ts`. Key behaviors:
- 6 rule categories: casing, punctuation, emoji limits, banned phrases, catchphrase frequency caps (per day, in avatar's timezone), length
- Pure-deterministic regex / count operations
- Read-only — never mutates input
- Catchphrase counter is *checked* but not *incremented* here; increment happens in Orchestrator's send-handler after the message actually goes out

### 6.4 Catchphrase counter table

```sql
CREATE TABLE catchphrase_usage (
  avatar_id  TEXT NOT NULL,
  date       TEXT NOT NULL,    -- YYYY-MM-DD in avatar's local timezone
  phrase     TEXT NOT NULL,
  count      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (avatar_id, date, phrase)
);
```

Reset is implicit (new dates create new rows). Old rows auto-cleaned after 90 days by a maintenance job.

## 7. Image generation (D6, locked inline)

### 7.1 flux.md schema

```yaml
---
schema_version: 1
descriptors:
  - "ash brown shoulder-length hair"
  - "hazel eyes"
  - "soft rounded jaw"
  - "olive skin"
  - "light freckles across nose"
  - "5'4 height"
  - "tiny scar on left wrist"   # distinguishing mark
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
lora_path: null    # set after operator runs LoRA training (optional)
---
```

### 7.2 Prompt assembly

```typescript
function buildFluxPrompt(flux: FluxConfig, setting: string, mood?: string): { prompt: string; seed: number } {
  const descriptors = flux.descriptors.join(", ");
  const settingPrompt = flux.settings[setting].promptTemplate;
  const moodModifier = mood ? `, ${mood}` : "";
  const prompt = `${descriptors}, ${settingPrompt}${moodModifier}, photographic, natural lighting, no text, no watermark`;
  const seedRange = flux.settings[setting].seedRange;
  const seed = randomInRange(seedRange[0], seedRange[1]);
  return { prompt, seed };
}
```

### 7.3 Output

Image is downloaded from Replicate's URL, written to `~/.personae/avatars/<name>/assets/img_<ts>_<seed>.jpg`, path returned. Dimensions: 1024×1024 (Flux default for Instagram-style square).

### 7.4 Negative prompt

A small fixed negative prompt prevents common Flux artifacts: `"text, watermark, logo, signature, bad anatomy, distorted face, blurry"`. Applied to every call.

## 8. Voice note generation (D7, locked inline)

### 8.1 Voice clone setup (one-time per avatar)

During the avatar wizard step 3, operator uploads 90s of clean audio (or picks a stock voice). Generation calls `elevenlabsAdapter.cloneVoice()` (Instant Voice API). Returns `voice_id`. Stored in `voice.md` frontmatter.

### 8.2 TTS call

```typescript
async function generateVoiceNote(input: VoiceNoteInput): Promise<VoiceNoteOutput> {
  // Voice rules already enforced on input.text by caller — we don't re-check.
  // But we DO normalize: e.g. "$20" → "twenty bucks", "fr" not as digits, etc.
  const normalized = normalizeForTTS(input.text);
  const result = await withRetry(() =>
    elevenlabsAdapter.textToSpeech({
      voice_id: input.voice.voice_id!,
      text: normalized,
      model_id: "eleven_turbo_v2_5",
      voice_settings: {
        stability: 0.45,
        similarity_boost: 0.75,
        style: 0.3,         // adds expressiveness
        use_speaker_boost: true,
      },
    })
  );
  const path = `${assetsDir}/vn_${nowTs()}_${randomShortId()}.mp3`;
  await fs.writeFile(path, result.audio);
  return { path, duration_ms: estimateDuration(input.text), cost: { usd: result.cost_usd, ... } };
}
```

### 8.3 Voice rule extension for TTS

`voice.md` can include a `tts_rules` block:
```yaml
tts_rules:
  read_numbers_as_words: true
  end_with_yawn_probability: 0.3
  mid_sentence_giggle_probability: 0.05
  audible_breath_before_long_sentences: true
```

These are passed to the normalizer and to ElevenLabs' style/speaker_boost knobs. v1 implements `read_numbers_as_words` only; the others are designed-but-deferred.

## 9. Distillation calls (D8 + D9)

Both follow the same shape: tool-use call, structured output, applied by the consumer.

### 9.1 distillSummary (called by Memory's cold summarizer)

System prompt: cached prefix (persona) + dynamic (existing AUTO blocks + new messages + facts).
Tool: `submit_summary_delta` with schema for `likes_delta`, `dislikes_delta`, `timeline_delta`. Each delta has `add` and `deprecate` arrays.
Output format: structured deltas; consumer (Memory) applies them to AUTO blocks of likes.md / dislikes.md / timeline.md.

### 9.2 distillLessons (called by Orchestrator's trainer)

System prompt: cached prefix + dynamic (signal logs since last run + existing dont_do/do_more/lessons).
Tool: `submit_lessons_delta` with per-user and per-avatar delta arrays.
Output: structured deltas; consumer (Orchestrator → Memory) applies them to per-user dont_do.md/do_more.md and per-avatar lessons.md.

Full prompt text for both lives in `src/prompts/`. Each prompt is tested via golden fixtures (decision 4).

## 10. Advisor interface (D10, the Hybrid orchestrator decision)

### 10.1 Three v1 use-cases

| Kind | Triggered by | Question to Claude | Decision shape |
|---|---|---|---|
| `should_proactive_reach_out` | Daily at avatar's wake time | "Given recent chat patterns, should the avatar proactively message anyone today?" | `{ decision: "yes" \| "no" \| "skip"; targets?: PersonId[]; rationale }` |
| `resolve_fact_conflict` | Validator finds stated/stated conflict | "Two stated facts conflict. Given chat context, which is more credible?" | `{ preferred: "existing" \| "new" \| "neither"; rationale; confidence: "high"\|"medium"\|"low" }` |
| `extract_edit_pattern` | After 5 consecutive operator edits | "What pattern is the operator teaching me?" | `{ pattern: string; suggestedRule?: string; rationale }` |

### 10.2 Tool schema

Each kind gets its own tool. Advisor `ask()` picks the right tool based on `question.kind` and forces it via `tool_choice`.

### 10.3 Cost ceiling

Advisor calls are **bounded**: at most one per kind per avatar per hour (rate-limited). v1 isn't running an open agent loop — every Advisor call is one shot, audit-logged, and cost-capped.

### 10.4 Auditability

Every `ask()` writes to `audit_log` with `op: "advisor"`, `kind`, `cost_usd`, the input question summary, and the decision + rationale. Operator can review what the AI suggested and whether they followed it.

### 10.5 v2-deferred kinds

- `detect_persona_drift` (review last 50 outputs vs persona.md)
- `synthesize_topic_summary` (across multiple users)
- `predict_optimal_post_time` (per avatar)

## 11. Recording adapter (D4)

Pattern locked in `docs/diagrams/023-generation-recording-adapter.html`. Concrete implementation:

```typescript
// src/adapters/recording.ts

const FIXTURE_ROOT = path.join(__dirname, "../../tests/__fixtures__");

export async function loadFixture(adapter: string, scenario: string): Promise<unknown> {
  const file = path.join(FIXTURE_ROOT, adapter, `${scenario}.json`);
  if (!await fileExists(file)) {
    throw new Error(`No fixture for ${adapter}/${scenario}. Re-record with PERSONAE_GEN_MODE=record.`);
  }
  const fixture = JSON.parse(await fs.readFile(file, "utf8"));
  return fixture.response;
}

export async function saveFixture(adapter: string, scenario: string, request: unknown, response: unknown): Promise<void> {
  const file = path.join(FIXTURE_ROOT, adapter, `${scenario}.json`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const sanitized = sanitizeRequest(request);  // strip API keys, Authorization headers
  await fs.writeFile(file, JSON.stringify({ scenario, recorded_at: nowIso(), request: sanitized, response }, null, 2));
}
```

Pre-commit lint (`scripts/lint-fixtures.ts`) regex-scans every fixture for API key patterns (`sk-ant-`, `sk-`, `.eleven-labs-api`) and fails the commit if found.

## 12. Error handling, retry, concurrency (D5)

Wrapper covered in §5.4 and `docs/diagrams/024-generation-error-handling.html`. Implementation in `src/retry.ts` and `src/concurrency.ts`.

Concurrency caps:
```typescript
const claudeLimit = pLimit(config.generation.claudeConcurrency ?? 5);
const elevenlabsLimit = pLimit(config.generation.elevenlabsConcurrency ?? 3);
const replicateLimit = pLimit(config.generation.replicateConcurrency ?? 2);
```

Each adapter wraps its async calls with its limit. Queue depth + average wait time exposed via `getMetrics()` for the dashboard.

## 13. Cost tracking

Every successful generation call returns `cost: GenerationCost`:

```typescript
export interface GenerationCost {
  usd: number;
  tokens?: { cached: number; input: number; output: number };
  source: "claude-code" | "elevenlabs" | "replicate";
  ts: string;
}
```

Caller (Orchestrator) writes to `audit_log` and `cost_log`:
```sql
CREATE TABLE cost_log (
  avatar_id  TEXT NOT NULL,
  date       TEXT NOT NULL,    -- YYYY-MM-DD
  source     TEXT NOT NULL,    -- "claude-code" | "elevenlabs" | "replicate"
  total_usd  REAL NOT NULL,
  call_count INTEGER NOT NULL,
  PRIMARY KEY (avatar_id, date, source)
);
```

Note: **Claude Code costs always report `usd: 0` to the cost_log** since they're covered by the operator's subscription (decision 62). The dashboard surfaces this with an info banner. Token counts are still tracked for diagnostics.

## 14. Streaming (D11, locked inline: batch in v1)

V1 ships **batch only** — every Claude/EL/Replicate call returns its full response before Generation returns. Reasoning:
- HIL gates every outbound message — the operator sees only the final draft. Streaming partial tokens to the UI saves no time.
- The `submit_reply` tool-use response comes back as a single block from the SDK; there's no native streaming for tool-use.
- Implementation simpler.

V2 may add streaming for the dashboard "live audit log" (show what the avatar is reasoning about in real time). Deferred.

## 15. Tests

Per `docs/CONVENTIONS.md` rule 4 + `docs/TESTING.md` 5-layer strategy. Coverage target: **90% lines, 85% branches** for `@personae/generation`.

### 15.1 Unit
- `enforceVoiceRules`: 50+ tests covering each of the 6 rule categories, edge cases (empty string, only emojis, only banned phrases, exactly-at-cap)
- `buildFluxPrompt`: deterministic given inputs; randomInRange covered separately
- `rejectManipulationFacts`: 20 cases — banlist match, no match, mixed
- `computeCost`: token-count → USD calculation per provider
- Recording adapter: scenario lookup, missing-fixture error, sanitization

### 15.2 Integration (with vitest + tmp dir + fake adapters)
- Full reply pipeline: input → claude-code-adapter → tool-use response → voice rules check → output
- Voice rules first-fail-then-retry → second-fail-escalate
- Distillation calls: input → fixture → structured output applied
- Advisor: each of the 3 v1 use-cases with canned fixture, output matches expected shape

### 15.3 Golden (snapshot)
- Reply prompt with persona Maya + canned context → fixture content matches snapshot
- Distill summary prompt + fixture → snapshot
- Voice rules violations report: malformed reply → expected violations array

### 15.4 Edge / property
- Random unicode in incoming → tool-use call doesn't crash
- 1k random voice rule configurations with 1k random texts → enforcer never throws, always returns either pass or violations

### 15.5 Cost-replay
- Every fixture in `__fixtures__/` re-runs in CI; if any prompt-template change makes a fixture stale, golden test fails with a redline instructing `pnpm record`.

## 16. What this sub-spec does *not* cover

- The CLI test runner (`personae chat <avatar>`) — that's a v1 inclusion at the apps/ layer, not Generation
- The HIL queue UI — that's Frontend + Orchestrator
- Cron tick / action chooser / kill switches — Orchestrator
- Persona/voice/flux file format authoritative source — Persona Studio sub-spec (Generation only consumes; Persona writes)
- `merges.jsonl`, `validator_log.jsonl`, `summarizer_log.jsonl` shapes — Memory + Orchestrator
- The exact Anthropic prompt-cache pricing math — covered in `docs/TESTING.md` cost-replay layer

## 17. Open questions for sub-spec sign-off

1. **Claude Code SDK availability** — confirm `@anthropic-ai/claude-code` is the right package name. If the actual SDK is named differently, the adapter import changes (mechanism stays the same).
2. **Per-call timeout** — defaulting to 60s for Claude reply, 120s for image gen, 30s for voice TTS. Operator-tunable. Confirm or override.
3. **Banlist scope** — current banlist (`lonely`, `vulnerable`, `gullible`, `willing to pay`, `easy to convince`, `sucker`, `mark`) — add or remove anything?
4. **Advisor v1 use-cases** — three locked above. Want any of the v2 ones (drift detection, topic synthesis, post-time prediction) brought into v1?
5. **Streaming** — confirm batch-only in v1, or add streaming for live audit log now?
6. **Anything in this sub-spec you want to change** before subagents start implementing.

## 18. Appendix — references

- Parent design: `docs/specs/2026-05-03-personae-parent-design.md` (decisions 1–43, plus amendment 1)
- Memory sub-spec: `docs/specs/2026-05-03-memory-store.md` (consumer of generateReply, distillSummary, distillLessons)
- Brainstorm log: `docs/BRAINSTORM_STATE.md` (decisions 58–64 with rationale)
- Diagrams 020–024: visual brainstorm artifacts saved to `docs/diagrams/`
- Conventions: `docs/CONVENTIONS.md`
- Testing strategy: `docs/TESTING.md`
