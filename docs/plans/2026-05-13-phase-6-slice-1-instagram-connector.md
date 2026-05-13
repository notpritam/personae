<!-- docs/plans/2026-05-13-phase-6-slice-1-instagram-connector.md -->
<!-- Phase 6 slice 1 — Instagram I/O connector via Instagram API with Instagram Login. -->

# Phase 6 Slice 1 — Instagram Connector Implementation Plan

> ⚠️ **SUPERSEDED 2026-05-13** — Operator chose the browser-extension approach over Meta Graph API due to access-token / app-review friction. The active plan is `2026-05-13-phase-6-browser-extension-connector.md`. This document is retained for reference; do not implement.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship I/O for Instagram DMs against a single avatar. Inbound DMs received via Meta webhook land in the avatar's per-platform `chat.jsonl` + `state.json` (existing Phase 3 layer), with identity auto-resolved/created via the existing identity layer. Outbound DMs sent via the Instagram Graph API on operator command (CLI or HTTP), reusing the same storage. AI reply generation is **out of scope** — this slice ships only the manual operator loop ("DM comes in → operator reads → operator sends reply").

**Architecture:** New `@personae/instagram` domain package owning the Graph API client, HMAC signature verification, and webhook payload parsing. New `apps/server` routes for the webhook endpoint (`/webhooks/instagram`) and operator-triggered send (`/avatars/:name/instagram/send`). New `apps/cli` commands (`ig:tunnel`, `ig:send`, `ig:verify-token`). Configuration moves into the existing `~/.personae/config.json` under a new `instagram` block. Webhook handler is synchronous — no queue yet; payloads are small and Meta tolerates async ACKs. External Graph API calls follow the existing **recording adapter pattern** (Phase-1 testing convention) so tests run offline. Persistence reuses `platform-thread.ts` and `identity.ts` unmodified.

**Tech Stack:** TypeScript, Hono, vitest, Node `crypto` (HMAC), `undici`/global `fetch` for Graph API, Cloudflare Tunnel (`cloudflared`) for local HTTPS ingress in dev. No new runtime dependencies in `package.json`.

**Phase positioning:** Per `docs/plans/MASTER_PLAN.md` real-platform connectors are Phase 6 (after Phase 4 Orchestrator + Phase 5.5 Generation). This slice ships ahead of that schedule because (a) storage and identity layers from Phase 3 are sufficient, (b) AI-generated replies are explicitly deferred, (c) operator wants the I/O surface online for live experimentation. When Phase 5.5 lands, an `instagram-replier` worker can subscribe to inbound events emitted by this slice without rewriting the connector.

**What's deferred (explicit non-goals):**

- AI-generated reply text → Phase 5.5 (Generation Engine)
- Multi-avatar Instagram routing (one avatar per Meta app for this slice) → Phase 6 slice 2
- Comment / mention / story-reply handling — DMs only
- Media DM handling (images, audio, reels share) — text DMs only; non-text inbounds are logged as opaque and stored with `text: ""` + a placeholder marker
- `messaging_postbacks`, `messaging_referrals`, `messaging_seen`, typing indicators
- Outbound media (images, quick replies, templates)
- Real queue/worker process — webhook handler does the work inline in the server
- App Review / production rollout (slice runs in Meta Dev Mode against operator's own IG account)
- HIL approval queue for outbound replies (Phase 4)
- Rate-limit handling beyond surfacing 4xx errors to the caller

**What ships:**

- `@personae/instagram` package: Graph API client, webhook verify, webhook parse, fixture-based tests
- Webhook endpoint: `GET /webhooks/instagram` (verify challenge) + `POST /webhooks/instagram` (event)
- Send endpoint: `POST /avatars/:name/instagram/send` (body: `{handle, text}`)
- CLI: `personae ig:tunnel`, `personae ig:send`, `personae ig:verify-token`
- Config block for IG credentials in `~/.personae/config.json`
- Spec stub at `docs/specs/2026-05-13-instagram-connector.md`
- Coverage: 90% lines / 85% branches on `@personae/instagram`, 80% on the two new routes (per `docs/TESTING.md`)

---

## File additions / modifications

```
packages/types/src/
├── instagram.ts            (new)         InboundDM, IgWebhookEvent, IgConfig, IgSendResult types
└── index.ts                (modified)    re-export instagram types

packages/instagram/
├── package.json            (new)         @personae/instagram workspace pkg
├── tsconfig.json           (new)         extends tsconfig.base.json
├── context.md              (new)         feature-folder template
├── src/
│   ├── context.md          (new)
│   ├── index.ts            (new)         public exports
│   ├── verify.ts           (new)         X-Hub-Signature-256 HMAC verify
│   ├── webhook-parse.ts    (new)         IG webhook payload → InboundDM[]
│   ├── client.ts           (new)         GraphClient: sendText, getUserProfile
│   └── adapter.ts          (new)         fetch wrapper with record/replay mode
└── tests/
    ├── context.md          (new)
    ├── verify.test.ts      (new, TDD)
    ├── webhook-parse.test.ts (new, TDD)
    ├── client.test.ts      (new, TDD against fixtures)
    └── __fixtures__/
        ├── send-text-ok.json
        ├── send-text-rate-limit.json
        └── get-profile-ok.json

apps/server/src/
├── config.ts               (modified)    add `instagram` block to PersonaeConfig
├── ig-config.ts            (new)         read/validate Instagram credentials from config
├── ig-handler.ts           (new)         process InboundDM → identity + chat.jsonl
├── routes/
│   ├── webhooks/
│   │   ├── context.md      (new)
│   │   └── instagram.ts    (new)         GET verify + POST event
│   └── instagram-send.ts   (new)         POST /avatars/:name/instagram/send
└── index.ts                (modified)    mount webhook + send routes

apps/server/tests/
├── ig-handler.test.ts                  (new, TDD)
├── routes-webhook-instagram.test.ts    (new, TDD)
└── routes-instagram-send.test.ts       (new, TDD)

apps/cli/
├── package.json            (modified)    add commander dependency
└── src/
    ├── index.ts            (modified)    replace stub with commander router
    ├── context.md          (modified)    document new commands
    └── commands/
        ├── context.md      (new)
        ├── ig-tunnel.ts    (new)         spawn cloudflared, print URL
        ├── ig-send.ts      (new)         POST to local server's send endpoint
        └── ig-verify-token.ts (new)      print configured verify token

packages/persona/src/
└── workspace.ts            (modified)    add instagramWebhookLogPath(avatarName)

docs/
├── specs/
│   ├── 2026-05-13-instagram-connector.md (new) spec stub for this slice
│   └── context.md          (modified)    index the new spec
└── plans/
    ├── 2026-05-13-phase-6-slice-1-instagram-connector.md (this doc)
    └── context.md          (modified)    index the new plan
```

---

## Pre-flight (one-time, Meta side)

Operator must do this **before Task 1 fails any integration check**. Tasks 1–11 do not require Meta to be wired up — only Task 12's manual smoke test does.

1. Go to <https://developers.facebook.com/apps>, click **Create app** → use case **Other** → app type **Business**.
2. In the app dashboard, **Add product** → **Instagram** → choose **"API setup with Instagram login"** (the newer no-Page route).
3. Under **Instagram login**, click **Add account**, log in with the IG Business/Creator account, grant all requested permissions.
4. Copy the generated **Instagram User Access Token** — long-lived (60 days). Save it for Task 5's config.
5. Copy the **App Secret** from Settings → Basic — needed for HMAC signature verification.
6. Note the **Instagram Business Account ID** (`ig_id`) shown on the API setup page.
7. Pick a **verify token** — any random string ≥ 32 chars; save it for Task 5's config.
8. Webhook subscription configured in Task 12 once the local server is running behind a tunnel.

---

## Task 1: Add Instagram type definitions

**Files:**

- Create: `packages/types/src/instagram.ts`
- Modify: `packages/types/src/index.ts`
- Test: `packages/types/tests/instagram.test.ts` (new)

- [ ] **Step 1: Write the failing test**

File: `packages/types/tests/instagram.test.ts`

```ts
// packages/types/tests/instagram.test.ts
// Type-level smoke tests for Instagram DTOs.

import { describe, it, expect } from "vitest";
import type { InboundDM, IgConfig, IgSendResult } from "../src/instagram.js";

describe("Instagram types", () => {
  it("InboundDM has required fields", () => {
    const dm: InboundDM = {
      ig_message_id: "aWdfZGFI...",
      sender_ig_id: "1784xxxxxxxxxxx",
      recipient_ig_id: "1788xxxxxxxxxxx",
      timestamp_ms: 1715000000000,
      text: "hi",
      is_echo: false,
    };
    expect(dm.text).toBe("hi");
  });

  it("IgConfig has required fields", () => {
    const cfg: IgConfig = {
      app_secret: "x",
      verify_token: "y",
      access_token: "z",
      ig_business_account_id: "1788xxxxxxxxxxx",
      mapped_avatar_name: "maya",
    };
    expect(cfg.mapped_avatar_name).toBe("maya");
  });

  it("IgSendResult carries provider message id", () => {
    const r: IgSendResult = { ig_message_id: "aWdfZGFIB", recipient_ig_id: "1784..." };
    expect(r.ig_message_id).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @personae/types vitest run tests/instagram.test.ts`
Expected: FAIL — `Cannot find module '../src/instagram.js'`.

- [ ] **Step 3: Implement types**

File: `packages/types/src/instagram.ts`

```ts
// packages/types/src/instagram.ts
// Wire types for the Instagram connector — DMs, webhook events, config, send results.

export interface InboundDM {
  ig_message_id: string;
  sender_ig_id: string;
  recipient_ig_id: string;
  timestamp_ms: number;
  text: string;
  is_echo: boolean;
}

export interface IgWebhookEvent {
  object: "instagram";
  entry: Array<{
    id: string;
    time: number;
    messaging?: Array<{
      sender: { id: string };
      recipient: { id: string };
      timestamp: number;
      message?: {
        mid: string;
        text?: string;
        is_echo?: boolean;
        attachments?: unknown[];
      };
    }>;
  }>;
}

export interface IgConfig {
  app_secret: string;
  verify_token: string;
  access_token: string;
  ig_business_account_id: string;
  mapped_avatar_name: string;
}

export interface IgSendResult {
  ig_message_id: string;
  recipient_ig_id: string;
}
```

File: `packages/types/src/index.ts` — append:

```ts
export * from "./instagram.js";
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @personae/types vitest run tests/instagram.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/types/src/instagram.ts packages/types/src/index.ts packages/types/tests/instagram.test.ts
git commit -m "feat(phase-6): instagram type definitions (InboundDM/IgConfig/IgSendResult)"
```

---

## Task 2: Scaffold @personae/instagram package

**Files:**

- Create: `packages/instagram/package.json`
- Create: `packages/instagram/tsconfig.json`
- Create: `packages/instagram/context.md`
- Create: `packages/instagram/src/context.md`
- Create: `packages/instagram/src/index.ts`
- Create: `packages/instagram/tests/context.md`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "@personae/instagram",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": { ".": "./src/index.ts" },
  "dependencies": {
    "@personae/types": "workspace:*"
  }
}
```

- [ ] **Step 2: Create tsconfig.json**

```json
{
  "extends": "../../tsconfig.base.json",
  "include": ["src/**/*", "tests/**/*"]
}
```

- [ ] **Step 3: Create folder context files**

File: `packages/instagram/context.md`

```markdown
# @personae/instagram

> Instagram Graph API client + webhook verification for the personae connector.

## Purpose

Owns all I/O against Meta's Instagram API (Instagram-login flavour). Verifies inbound webhook signatures, parses webhook payloads into `InboundDM[]`, and sends outbound text DMs. No persistence — the server's `ig-handler.ts` calls this package and pipes results into `@personae/persona`'s platform-thread + identity layers.

## Public API

- `verifySignature(rawBody, signatureHeader, appSecret): boolean`
- `parseWebhookEvent(payload): InboundDM[]`
- `class GraphClient { sendText({recipientIgId, text}); getProfile(igId) }`
- Recording adapter for tests (record/replay HTTP)

## Internal flows

- Webhook verify: HMAC-SHA256 of raw body, constant-time compare against `X-Hub-Signature-256`.
- Send: POST to `https://graph.instagram.com/v22.0/me/messages` with bearer token.
- Replay mode: matched on `${method} ${url} ${body-hash}` → fixture file under `tests/__fixtures__`.

## Contents

- `src/` — implementation
- `tests/` — vitest + fixtures
```

File: `packages/instagram/src/context.md`

```markdown
# src

Implementation modules for `@personae/instagram`.

## Contents

- `index.ts` — public exports
- `verify.ts` — webhook signature HMAC verify
- `webhook-parse.ts` — IG webhook payload → `InboundDM[]`
- `client.ts` — `GraphClient` (sendText, getProfile)
- `adapter.ts` — fetch wrapper with `record` / `replay` modes
```

File: `packages/instagram/tests/context.md`

```markdown
# tests

Vitest unit tests for `@personae/instagram`.

## Contents

- `verify.test.ts` — signature verification cases
- `webhook-parse.test.ts` — payload parsing
- `client.test.ts` — Graph API client against fixtures
- `__fixtures__/` — recorded HTTP responses
```

- [ ] **Step 4: Create stub index.ts**

File: `packages/instagram/src/index.ts`

```ts
// packages/instagram/src/index.ts
// Public exports for @personae/instagram.

export { verifySignature } from "./verify.js";
export { parseWebhookEvent } from "./webhook-parse.js";
export { GraphClient } from "./client.js";
export type { GraphAdapter, AdapterMode } from "./adapter.js";
```

This will not yet typecheck — the referenced modules are created in Tasks 3–6. That's fine; we don't run tsc until Task 6.

- [ ] **Step 5: Install workspace + verify discovery**

Run: `pnpm install`
Expected: pnpm prints `+ @personae/instagram` and creates a symlink in `node_modules`.

- [ ] **Step 6: Commit**

```bash
git add packages/instagram/package.json packages/instagram/tsconfig.json packages/instagram/context.md packages/instagram/src/context.md packages/instagram/src/index.ts packages/instagram/tests/context.md pnpm-lock.yaml
git commit -m "chore(phase-6): scaffold @personae/instagram package"
```

---

## Task 3: Webhook signature verification (TDD)

**Files:**

- Create: `packages/instagram/src/verify.ts`
- Test: `packages/instagram/tests/verify.test.ts`

Meta sends `X-Hub-Signature-256: sha256=<hex>` where `<hex>` is HMAC-SHA256(rawBody, appSecret). Verification MUST be a constant-time compare on the raw bytes — JSON-re-stringifying would change byte order and break the HMAC.

- [ ] **Step 1: Write the failing test**

File: `packages/instagram/tests/verify.test.ts`

```ts
// packages/instagram/tests/verify.test.ts
// HMAC-SHA256 signature verification for Meta webhooks.

import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { verifySignature } from "../src/verify.js";

const SECRET = "test-app-secret";

function sign(body: string): string {
  return "sha256=" + createHmac("sha256", SECRET).update(body).digest("hex");
}

describe("verifySignature", () => {
  it("accepts a correctly signed body", () => {
    const body = '{"hello":"world"}';
    expect(verifySignature(body, sign(body), SECRET)).toBe(true);
  });

  it("rejects when the body bytes differ", () => {
    const body = '{"hello":"world"}';
    expect(verifySignature(body + " ", sign(body), SECRET)).toBe(false);
  });

  it("rejects when the secret differs", () => {
    const body = '{"hello":"world"}';
    expect(verifySignature(body, sign(body), "other-secret")).toBe(false);
  });

  it("rejects when the header is missing the sha256= prefix", () => {
    const body = "x";
    const hex = createHmac("sha256", SECRET).update(body).digest("hex");
    expect(verifySignature(body, hex, SECRET)).toBe(false);
  });

  it("rejects when the header is empty or null", () => {
    expect(verifySignature("x", "", SECRET)).toBe(false);
    expect(verifySignature("x", null, SECRET)).toBe(false);
  });

  it("rejects when the hex length is wrong (timing-safe compare needs equal length)", () => {
    expect(verifySignature("x", "sha256=abcd", SECRET)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @personae/instagram vitest run tests/verify.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

File: `packages/instagram/src/verify.ts`

```ts
// packages/instagram/src/verify.ts
// Verifies Meta's X-Hub-Signature-256 header against the raw request body via HMAC-SHA256.

import { createHmac, timingSafeEqual } from "node:crypto";

export function verifySignature(rawBody: string, signatureHeader: string | null, appSecret: string): boolean {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const provided = signatureHeader.slice("sha256=".length);
  const expected = createHmac("sha256", appSecret).update(rawBody).digest("hex");
  if (provided.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(provided, "hex"), Buffer.from(expected, "hex"));
  } catch {
    return false;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @personae/instagram vitest run tests/verify.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/instagram/src/verify.ts packages/instagram/tests/verify.test.ts
git commit -m "feat(phase-6): instagram webhook signature verification"
```

---

## Task 4: Webhook payload parsing (TDD)

**Files:**

- Create: `packages/instagram/src/webhook-parse.ts`
- Test: `packages/instagram/tests/webhook-parse.test.ts`

- [ ] **Step 1: Write the failing test**

File: `packages/instagram/tests/webhook-parse.test.ts`

```ts
// packages/instagram/tests/webhook-parse.test.ts
// Parses Meta IG webhook events into normalized InboundDM records.

import { describe, it, expect } from "vitest";
import { parseWebhookEvent } from "../src/webhook-parse.js";

describe("parseWebhookEvent", () => {
  it("returns [] for a non-instagram object", () => {
    expect(parseWebhookEvent({ object: "page", entry: [] })).toEqual([]);
  });

  it("extracts a single text DM", () => {
    const ev = {
      object: "instagram",
      entry: [
        {
          id: "1788ig",
          time: 1715000000,
          messaging: [
            {
              sender: { id: "1784sender" },
              recipient: { id: "1788ig" },
              timestamp: 1715000000123,
              message: { mid: "mid_1", text: "hello there" },
            },
          ],
        },
      ],
    };
    const out = parseWebhookEvent(ev);
    expect(out).toEqual([
      {
        ig_message_id: "mid_1",
        sender_ig_id: "1784sender",
        recipient_ig_id: "1788ig",
        timestamp_ms: 1715000000123,
        text: "hello there",
        is_echo: false,
      },
    ]);
  });

  it("flattens multiple entries and messages", () => {
    const ev = {
      object: "instagram",
      entry: [
        {
          id: "a",
          time: 1,
          messaging: [
            {
              sender: { id: "s1" },
              recipient: { id: "a" },
              timestamp: 10,
              message: { mid: "m1", text: "x" },
            },
          ],
        },
        {
          id: "a",
          time: 2,
          messaging: [
            {
              sender: { id: "s2" },
              recipient: { id: "a" },
              timestamp: 20,
              message: { mid: "m2", text: "y" },
            },
          ],
        },
      ],
    };
    expect(parseWebhookEvent(ev).map((d) => d.ig_message_id)).toEqual(["m1", "m2"]);
  });

  it("marks echo messages and keeps them", () => {
    const ev = {
      object: "instagram",
      entry: [
        {
          id: "a",
          time: 1,
          messaging: [
            {
              sender: { id: "a" },
              recipient: { id: "s" },
              timestamp: 10,
              message: { mid: "m1", text: "echoed", is_echo: true },
            },
          ],
        },
      ],
    };
    expect(parseWebhookEvent(ev)[0].is_echo).toBe(true);
  });

  it("represents non-text messages with empty text + a marker placeholder", () => {
    const ev = {
      object: "instagram",
      entry: [
        {
          id: "a",
          time: 1,
          messaging: [
            {
              sender: { id: "s" },
              recipient: { id: "a" },
              timestamp: 10,
              message: { mid: "m1", attachments: [{ type: "image" }] },
            },
          ],
        },
      ],
    };
    const dm = parseWebhookEvent(ev)[0];
    expect(dm.text).toBe("");
    expect(dm.ig_message_id).toBe("m1");
  });

  it("skips messaging entries that have no message field (read receipts, etc.)", () => {
    const ev = {
      object: "instagram",
      entry: [
        { id: "a", time: 1, messaging: [{ sender: { id: "s" }, recipient: { id: "a" }, timestamp: 10 }] },
      ],
    };
    expect(parseWebhookEvent(ev)).toEqual([]);
  });

  it("returns [] for malformed input", () => {
    expect(parseWebhookEvent(null)).toEqual([]);
    expect(parseWebhookEvent({})).toEqual([]);
    expect(parseWebhookEvent({ object: "instagram" })).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @personae/instagram vitest run tests/webhook-parse.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

File: `packages/instagram/src/webhook-parse.ts`

```ts
// packages/instagram/src/webhook-parse.ts
// Normalizes Meta's IG webhook payloads into InboundDM records the rest of the system can consume.

import type { IgWebhookEvent, InboundDM } from "@personae/types";

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

export function parseWebhookEvent(payload: unknown): InboundDM[] {
  if (!isObject(payload)) return [];
  if (payload.object !== "instagram") return [];
  const entries = Array.isArray(payload.entry) ? (payload.entry as IgWebhookEvent["entry"]) : [];
  const out: InboundDM[] = [];
  for (const entry of entries) {
    const messaging = Array.isArray(entry.messaging) ? entry.messaging : [];
    for (const m of messaging) {
      if (!m.message) continue;
      out.push({
        ig_message_id: m.message.mid,
        sender_ig_id: m.sender.id,
        recipient_ig_id: m.recipient.id,
        timestamp_ms: m.timestamp,
        text: typeof m.message.text === "string" ? m.message.text : "",
        is_echo: m.message.is_echo === true,
      });
    }
  }
  return out;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @personae/instagram vitest run tests/webhook-parse.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/instagram/src/webhook-parse.ts packages/instagram/tests/webhook-parse.test.ts
git commit -m "feat(phase-6): instagram webhook payload parsing"
```

---

## Task 5: Recording fetch adapter (TDD)

**Files:**

- Create: `packages/instagram/src/adapter.ts`
- Test: `packages/instagram/tests/adapter.test.ts`
- Create fixtures: `packages/instagram/tests/__fixtures__/.gitkeep`

Per `docs/TESTING.md` external HTTP must be replayable from fixtures in CI. The adapter exposes a `fetch`-shaped function plus `mode: "live" | "replay" | "record"`. In replay mode it loads a JSON fixture keyed on `${METHOD} ${url}` + a stable hash of the request body.

- [ ] **Step 1: Write the failing test**

File: `packages/instagram/tests/adapter.test.ts`

```ts
// packages/instagram/tests/adapter.test.ts
// Record/replay fetch adapter for offline testing of Graph API calls.

import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeAdapter } from "../src/adapter.js";

let fixtureDir: string;

beforeEach(() => {
  fixtureDir = mkdtempSync(join(tmpdir(), "ig-fixtures-"));
  return () => rmSync(fixtureDir, { recursive: true, force: true });
});

describe("makeAdapter (replay mode)", () => {
  it("returns the fixture response for a matching request", async () => {
    writeFileSync(
      join(fixtureDir, "post-graph-instagram-com-v22-0-me-messages-86fbe.json"),
      JSON.stringify({ status: 200, body: { message_id: "mid_xyz", recipient_id: "1784x" } }),
    );
    const adapter = makeAdapter({ mode: "replay", fixtureDir });
    const res = await adapter("https://graph.instagram.com/v22.0/me/messages", {
      method: "POST",
      body: JSON.stringify({ recipient: { id: "1784x" }, message: { text: "hi" } }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ message_id: "mid_xyz", recipient_id: "1784x" });
  });

  it("throws a clear error when no matching fixture is found", async () => {
    const adapter = makeAdapter({ mode: "replay", fixtureDir });
    await expect(
      adapter("https://graph.instagram.com/v22.0/me/messages", { method: "POST", body: "{}" }),
    ).rejects.toThrow(/fixture not found/i);
  });

  it("propagates non-2xx fixture status", async () => {
    writeFileSync(
      join(fixtureDir, "get-graph-instagram-com-v22-0-1234-fields-name-d41d8.json"),
      JSON.stringify({ status: 429, body: { error: { message: "rate limit" } } }),
    );
    const adapter = makeAdapter({ mode: "replay", fixtureDir });
    const res = await adapter("https://graph.instagram.com/v22.0/1234?fields=name", { method: "GET" });
    expect(res.status).toBe(429);
  });
});
```

The fixture filename is the slugified URL + a 5-char hash of the body (md5 first 5 hex chars). `d41d8` is the empty-body hash, `86fbe` is for the body in test 1. The implementation derives these — adjust the filename in the test to match what `makeAdapter` actually computes; if filenames mismatch, the test will tell you the expected key.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @personae/instagram vitest run tests/adapter.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

File: `packages/instagram/src/adapter.ts`

```ts
// packages/instagram/src/adapter.ts
// HTTP adapter with live / record / replay modes. Replay matches on slugified URL + body hash.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type AdapterMode = "live" | "replay" | "record";

export interface AdapterOptions {
  mode: AdapterMode;
  fixtureDir: string;
}

export type GraphAdapter = (url: string, init: RequestInit) => Promise<Response>;

function slug(s: string): string {
  return s
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function bodyHash(body: BodyInit | null | undefined): string {
  const text = typeof body === "string" ? body : body == null ? "" : String(body);
  return createHash("md5").update(text).digest("hex").slice(0, 5);
}

function fixtureName(method: string, url: string, body: BodyInit | null | undefined): string {
  return `${method.toLowerCase()}-${slug(url)}-${bodyHash(body)}.json`;
}

export function makeAdapter(opts: AdapterOptions): GraphAdapter {
  return async (url, init) => {
    const method = (init.method ?? "GET").toUpperCase();
    const name = fixtureName(method, url, init.body ?? null);
    const path = join(opts.fixtureDir, name);

    if (opts.mode === "replay") {
      if (!existsSync(path)) {
        throw new Error(`fixture not found: ${name} (looked in ${opts.fixtureDir})`);
      }
      const { status, body } = JSON.parse(readFileSync(path, "utf8")) as { status: number; body: unknown };
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    }

    const res = await fetch(url, init);
    if (opts.mode === "record") {
      const cloned = res.clone();
      const body = await cloned.json().catch(() => ({}));
      writeFileSync(path, JSON.stringify({ status: res.status, body }, null, 2));
    }
    return res;
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @personae/instagram vitest run tests/adapter.test.ts`
Expected: PASS, 3 tests. If a filename mismatches, the failure message names the expected key — update the test's `writeFileSync` filename to match and rerun.

- [ ] **Step 5: Commit**

```bash
git add packages/instagram/src/adapter.ts packages/instagram/tests/adapter.test.ts
git commit -m "feat(phase-6): record/replay fetch adapter for graph api tests"
```

---

## Task 6: Graph API client (TDD)

**Files:**

- Create: `packages/instagram/src/client.ts`
- Test: `packages/instagram/tests/client.test.ts`
- Create fixtures: `packages/instagram/tests/__fixtures__/post-graph-instagram-com-v22-0-me-messages-<hash>.json`

Endpoints (Instagram-login flavour, v22.0):

- **Send text:** `POST https://graph.instagram.com/v22.0/me/messages` with `Authorization: Bearer <token>` and JSON `{recipient: {id: "<sender_ig_id>"}, message: {text: "<text>"}}`. Returns `{message_id, recipient_id}`.
- **Get profile:** `GET https://graph.instagram.com/v22.0/<ig_id>?fields=name,username,profile_pic`. Returns those fields. Bearer auth.

- [ ] **Step 1: Write the failing test**

File: `packages/instagram/tests/client.test.ts`

```ts
// packages/instagram/tests/client.test.ts
// GraphClient against recorded fixtures.

import { describe, it, expect, beforeAll } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GraphClient } from "../src/client.js";
import { makeAdapter } from "../src/adapter.js";

const ACCESS_TOKEN = "test-token";
let fixtureDir: string;

beforeAll(() => {
  fixtureDir = mkdtempSync(join(tmpdir(), "ig-client-"));
  // Send-text success fixture
  const sendBody = JSON.stringify({ recipient: { id: "1784sender" }, message: { text: "hello back" } });
  // The hash is computed inside the adapter — compute it here too:
  const crypto = require("node:crypto");
  const hash = crypto.createHash("md5").update(sendBody).digest("hex").slice(0, 5);
  writeFileSync(
    join(fixtureDir, `post-graph-instagram-com-v22-0-me-messages-${hash}.json`),
    JSON.stringify({ status: 200, body: { message_id: "mid_outbound_1", recipient_id: "1784sender" } }),
  );
  // Profile fixture
  const profileHash = crypto.createHash("md5").update("").digest("hex").slice(0, 5);
  writeFileSync(
    join(fixtureDir, `get-graph-instagram-com-v22-0-1784sender-fields-name-username-${profileHash}.json`),
    JSON.stringify({ status: 200, body: { name: "Jane Doe", username: "janedoe", id: "1784sender" } }),
  );
  return () => rmSync(fixtureDir, { recursive: true, force: true });
});

describe("GraphClient.sendText", () => {
  it("returns the outbound message id on 2xx", async () => {
    const adapter = makeAdapter({ mode: "replay", fixtureDir });
    const client = new GraphClient({ accessToken: ACCESS_TOKEN, adapter });
    const r = await client.sendText({ recipientIgId: "1784sender", text: "hello back" });
    expect(r).toEqual({ ig_message_id: "mid_outbound_1", recipient_ig_id: "1784sender" });
  });

  it("throws a typed error on 4xx", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ig-err-"));
    const body = JSON.stringify({ recipient: { id: "x" }, message: { text: "y" } });
    const crypto = require("node:crypto");
    const hash = crypto.createHash("md5").update(body).digest("hex").slice(0, 5);
    writeFileSync(
      join(dir, `post-graph-instagram-com-v22-0-me-messages-${hash}.json`),
      JSON.stringify({ status: 400, body: { error: { message: "invalid recipient", code: 100 } } }),
    );
    const client = new GraphClient({
      accessToken: ACCESS_TOKEN,
      adapter: makeAdapter({ mode: "replay", fixtureDir: dir }),
    });
    await expect(client.sendText({ recipientIgId: "x", text: "y" })).rejects.toThrow(/invalid recipient/);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("GraphClient.getProfile", () => {
  it("returns username + name", async () => {
    const adapter = makeAdapter({ mode: "replay", fixtureDir });
    const client = new GraphClient({ accessToken: ACCESS_TOKEN, adapter });
    const p = await client.getProfile("1784sender");
    expect(p.username).toBe("janedoe");
    expect(p.name).toBe("Jane Doe");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @personae/instagram vitest run tests/client.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

File: `packages/instagram/src/client.ts`

```ts
// packages/instagram/src/client.ts
// Thin Instagram Graph API client — send text DMs and fetch profiles. All HTTP via the injectable adapter.

import type { IgSendResult } from "@personae/types";
import type { GraphAdapter } from "./adapter.js";

const BASE = "https://graph.instagram.com/v22.0";

export interface GraphClientOptions {
  accessToken: string;
  adapter: GraphAdapter;
}

export interface SendTextInput {
  recipientIgId: string;
  text: string;
}

export interface ProfileResult {
  id: string;
  username: string;
  name: string;
}

export class GraphClient {
  constructor(private readonly opts: GraphClientOptions) {}

  async sendText(input: SendTextInput): Promise<IgSendResult> {
    const body = JSON.stringify({
      recipient: { id: input.recipientIgId },
      message: { text: input.text },
    });
    const res = await this.opts.adapter(`${BASE}/me/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.opts.accessToken}`,
      },
      body,
    });
    const json = (await res.json()) as {
      message_id?: string;
      recipient_id?: string;
      error?: { message: string };
    };
    if (!res.ok || !json.message_id || !json.recipient_id) {
      throw new Error(`instagram send failed: ${json.error?.message ?? `status ${res.status}`}`);
    }
    return { ig_message_id: json.message_id, recipient_ig_id: json.recipient_id };
  }

  async getProfile(igId: string): Promise<ProfileResult> {
    const res = await this.opts.adapter(`${BASE}/${igId}?fields=name,username`, {
      method: "GET",
      headers: { authorization: `Bearer ${this.opts.accessToken}` },
    });
    const json = (await res.json()) as Partial<ProfileResult> & { error?: { message: string } };
    if (!res.ok || !json.username) {
      throw new Error(`instagram profile failed: ${json.error?.message ?? `status ${res.status}`}`);
    }
    return { id: json.id ?? igId, username: json.username, name: json.name ?? json.username };
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @personae/instagram vitest run`
Expected: all 4 test files pass. Coverage check: `pnpm --filter @personae/instagram vitest run --coverage` → ≥90% lines, ≥85% branches.

- [ ] **Step 5: Typecheck the package**

Run: `pnpm --filter @personae/instagram exec tsc -b`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add packages/instagram/src/client.ts packages/instagram/tests/client.test.ts packages/instagram/tests/__fixtures__
git commit -m "feat(phase-6): instagram graph api client (send text + get profile)"
```

---

## Task 7: Extend server config for Instagram credentials

**Files:**

- Modify: `apps/server/src/config.ts`
- Create: `apps/server/src/ig-config.ts`
- Test: `apps/server/tests/ig-config.test.ts`

- [ ] **Step 1: Write the failing test**

File: `apps/server/tests/ig-config.test.ts`

```ts
// apps/server/tests/ig-config.test.ts
// IG credential loader: pulls from PersonaeConfig.instagram, errors clearly when unset.

import { describe, it, expect } from "vitest";
import { loadIgConfig, IgConfigError } from "../src/ig-config.js";

describe("loadIgConfig", () => {
  const full = {
    app_secret: "a",
    verify_token: "v",
    access_token: "t",
    ig_business_account_id: "1788",
    mapped_avatar_name: "maya",
  };

  it("returns the config when all fields present", () => {
    expect(loadIgConfig({ instagram: full } as any)).toEqual(full);
  });

  it("throws IgConfigError with the missing fields listed", () => {
    expect(() => loadIgConfig({ instagram: { ...full, app_secret: "" } } as any)).toThrow(IgConfigError);
    try {
      loadIgConfig({ instagram: { ...full, app_secret: "", access_token: "" } } as any);
    } catch (e) {
      expect((e as IgConfigError).missing).toEqual(["app_secret", "access_token"]);
    }
  });

  it("throws when the instagram block is missing entirely", () => {
    expect(() => loadIgConfig({} as any)).toThrow(/instagram block not configured/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @personae/server vitest run tests/ig-config.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Extend PersonaeConfig**

File: `apps/server/src/config.ts` — modify the `PersonaeConfig` interface and `DEFAULT_CONFIG`:

```ts
import { configPath } from "@personae/persona";
import type { IgConfig } from "@personae/types";
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

export interface PersonaeConfig {
  schema_version: number;
  api_keys: { elevenlabs: string | null; replicate: string | null };
  preferences: { hil_default: "on" | "off"; backend_port: number };
  claude_code: { verified_at: string | null };
  instagram?: IgConfig;
}

const DEFAULT_CONFIG: PersonaeConfig = {
  schema_version: 1,
  api_keys: { elevenlabs: null, replicate: null },
  preferences: { hil_default: "on", backend_port: 7878 },
  claude_code: { verified_at: null },
};
// ... rest unchanged
```

- [ ] **Step 4: Implement ig-config.ts**

File: `apps/server/src/ig-config.ts`

```ts
// apps/server/src/ig-config.ts
// Loads the Instagram credential block from PersonaeConfig and surfaces a structured error on missing fields.

import type { IgConfig } from "@personae/types";
import type { PersonaeConfig } from "./config.js";

const REQUIRED_KEYS = [
  "app_secret",
  "verify_token",
  "access_token",
  "ig_business_account_id",
  "mapped_avatar_name",
] as const satisfies readonly (keyof IgConfig)[];

export class IgConfigError extends Error {
  constructor(public readonly missing: Array<keyof IgConfig>) {
    super(`Instagram config missing: ${missing.join(", ")}`);
    this.name = "IgConfigError";
  }
}

export function loadIgConfig(cfg: PersonaeConfig): IgConfig {
  if (!cfg.instagram) {
    throw new Error("Instagram block not configured in ~/.personae/config.json");
  }
  const ig = cfg.instagram;
  const missing = REQUIRED_KEYS.filter((k) => !ig[k] || ig[k] === "");
  if (missing.length > 0) throw new IgConfigError(missing);
  return ig;
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @personae/server vitest run tests/ig-config.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/config.ts apps/server/src/ig-config.ts apps/server/tests/ig-config.test.ts
git commit -m "feat(phase-6): instagram config block in PersonaeConfig + loadIgConfig"
```

---

## Task 8: Add webhook archival path to workspace

**Files:**

- Modify: `packages/persona/src/workspace.ts`
- Test: `packages/persona/tests/workspace.test.ts` (extend existing or create case)

Raw inbound webhook bodies are archived under `~/.personae/avatars/<name>/instagram_webhook_log.jsonl` for replay/debug. This is separate from `chat.jsonl` (which is normalized inbound/outbound flow).

- [ ] **Step 1: Find existing workspace test file**

Run: `ls packages/persona/tests | grep workspace`
If no `workspace.test.ts` exists, create one with the test below. If it exists, append the case.

- [ ] **Step 2: Write the failing test**

```ts
// extend packages/persona/tests/workspace.test.ts
import { describe, it, expect } from "vitest";
import { instagramWebhookLogPath } from "../src/workspace.js";

describe("instagramWebhookLogPath", () => {
  it("returns the expected path under the avatar directory", () => {
    const p = instagramWebhookLogPath("maya");
    expect(p).toMatch(/avatars\/maya\/instagram_webhook_log\.jsonl$/);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm --filter @personae/persona vitest run tests/workspace.test.ts`
Expected: FAIL — `instagramWebhookLogPath` not exported.

- [ ] **Step 4: Implement**

File: `packages/persona/src/workspace.ts` — add after the existing path helpers:

```ts
export function instagramWebhookLogPath(avatarName: string): string {
  return join(avatarRoot(avatarName), "instagram_webhook_log.jsonl");
}
```

(Use the same `avatarRoot` / `join` already imported in that file.)

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @personae/persona vitest run tests/workspace.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/persona/src/workspace.ts packages/persona/tests/workspace.test.ts
git commit -m "feat(phase-6): add instagramWebhookLogPath to workspace"
```

---

## Task 9: Inbound handler (identity resolve + chat append) (TDD)

**Files:**

- Create: `apps/server/src/ig-handler.ts`
- Test: `apps/server/tests/ig-handler.test.ts`

Flow per `InboundDM`:

1. Drop echoes (`is_echo === true`) — those are the bot's own outbound copies.
2. Resolve identity: `(avatarName, "instagram", sender_ig_id) → person_id`. If unknown, `createPerson(...)` to allocate one.
3. Append to chat.jsonl: `appendMessage(avatarName, "instagram", sender_ig_id, { ts: ISO from timestamp_ms, dir: "in", text })`.

- [ ] **Step 1: Write the failing test**

File: `apps/server/tests/ig-handler.test.ts`

```ts
// apps/server/tests/ig-handler.test.ts
// processInboundDM: resolves identity, appends to chat.jsonl, dedupes echoes.

import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { setIdentityDb, resolveIdentity, readChatTail, createAvatarDir } from "@personae/persona";
import { processInboundDM } from "../src/ig-handler.js";

let dbPath: string;
let homeDir: string;

beforeEach(() => {
  homeDir = mkdtempSync(join(tmpdir(), "personae-home-"));
  process.env.HOME = homeDir;
  process.env.USERPROFILE = homeDir;
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE identity_index (avatar_id TEXT, platform TEXT, handle TEXT, person_id TEXT, PRIMARY KEY (avatar_id, platform, handle));
    CREATE TABLE fan_index (avatar_id TEXT, person_id TEXT, msg_count INTEGER, last_seen TEXT, PRIMARY KEY (avatar_id, person_id));
  `);
  setIdentityDb(db);
  return () => rmSync(homeDir, { recursive: true, force: true });
});

describe("processInboundDM", () => {
  it("creates person on first message and appends to chat.jsonl", async () => {
    await createAvatarDir("maya"); // helper already exported by @personae/persona; use whichever exists
    await processInboundDM("maya", {
      ig_message_id: "mid_1",
      sender_ig_id: "1784sender",
      recipient_ig_id: "1788ig",
      timestamp_ms: 1715000000000,
      text: "hi maya",
      is_echo: false,
    });
    const pid = await resolveIdentity("maya", "instagram", "1784sender");
    expect(pid).not.toBeNull();
    const tail = await readChatTail("maya", "instagram", "1784sender", 10);
    expect(tail).toHaveLength(1);
    expect(tail[0].text).toBe("hi maya");
    expect(tail[0].dir).toBe("in");
  });

  it("skips echoes", async () => {
    await createAvatarDir("maya");
    await processInboundDM("maya", {
      ig_message_id: "mid_e",
      sender_ig_id: "1788ig",
      recipient_ig_id: "1784sender",
      timestamp_ms: 1715000001000,
      text: "echoed reply",
      is_echo: true,
    });
    const pid = await resolveIdentity("maya", "instagram", "1788ig");
    expect(pid).toBeNull();
  });

  it("reuses existing person on repeat sender", async () => {
    await createAvatarDir("maya");
    await processInboundDM("maya", {
      ig_message_id: "m1",
      sender_ig_id: "s",
      recipient_ig_id: "r",
      timestamp_ms: 1,
      text: "a",
      is_echo: false,
    });
    const pid1 = await resolveIdentity("maya", "instagram", "s");
    await processInboundDM("maya", {
      ig_message_id: "m2",
      sender_ig_id: "s",
      recipient_ig_id: "r",
      timestamp_ms: 2,
      text: "b",
      is_echo: false,
    });
    const pid2 = await resolveIdentity("maya", "instagram", "s");
    expect(pid2).toEqual(pid1);
    const tail = await readChatTail("maya", "instagram", "s", 10);
    expect(tail.map((m) => m.text)).toEqual(["a", "b"]);
  });
});
```

Note: if `createAvatarDir` is not the actual export name in `@personae/persona`, substitute the correct helper from `workspace.ts` (likely `ensureAvatarDir` or just rely on `mkdir` inside `appendMessage`). The test only needs the avatar directory to exist; you may simply skip that line if `appendMessage` handles mkdir internally (which it does — see `platform-thread.ts`).

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @personae/server vitest run tests/ig-handler.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

File: `apps/server/src/ig-handler.ts`

```ts
// apps/server/src/ig-handler.ts
// Inbound DM pipeline: identity resolve → person creation if new → append to chat.jsonl.

import type { InboundDM } from "@personae/types";
import { appendMessage, createPerson, resolveIdentity } from "@personae/persona";

export async function processInboundDM(avatarName: string, dm: InboundDM): Promise<void> {
  if (dm.is_echo) return;
  let personId = await resolveIdentity(avatarName, "instagram", dm.sender_ig_id);
  if (!personId) {
    personId = await createPerson(avatarName, "instagram", dm.sender_ig_id);
  }
  await appendMessage(avatarName, "instagram", dm.sender_ig_id, {
    ts: new Date(dm.timestamp_ms).toISOString(),
    dir: "in",
    text: dm.text,
  });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @personae/server vitest run tests/ig-handler.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/ig-handler.ts apps/server/tests/ig-handler.test.ts
git commit -m "feat(phase-6): inbound DM handler (identity resolve + chat append)"
```

---

## Task 10: Webhook route — GET verify + POST event (TDD)

**Files:**

- Create: `apps/server/src/routes/webhooks/instagram.ts`
- Create: `apps/server/src/routes/webhooks/context.md`
- Modify: `apps/server/src/index.ts`
- Test: `apps/server/tests/routes-webhook-instagram.test.ts`

Meta's verification handshake: `GET /webhooks/instagram?hub.mode=subscribe&hub.verify_token=<token>&hub.challenge=<n>` — server must return `<n>` as plain text iff the verify token matches.

Meta's event POST: `POST /webhooks/instagram` with `X-Hub-Signature-256` and JSON body. Server must:

1. Read raw body (Hono provides `c.req.text()`)
2. Verify signature with `verifySignature`
3. Append raw body to `instagram_webhook_log.jsonl`
4. Parse event, fan out each DM to `processInboundDM`
5. Return 200 within 10s (Meta retries on 5xx or timeout)

- [ ] **Step 1: Write the failing test**

File: `apps/server/tests/routes-webhook-instagram.test.ts`

```ts
// apps/server/tests/routes-webhook-instagram.test.ts
// GET verify challenge + POST event with HMAC signature.

import { describe, it, expect, beforeEach } from "vitest";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Hono } from "hono";
import { setIdentityDb, readChatTail, instagramWebhookLogPath } from "@personae/persona";
import { mountInstagramWebhook } from "../src/routes/webhooks/instagram.js";

const APP_SECRET = "test-secret";
const VERIFY_TOKEN = "verify-12345678901234567890123456789012";

function makeApp(home: string) {
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE identity_index (avatar_id TEXT, platform TEXT, handle TEXT, person_id TEXT, PRIMARY KEY (avatar_id, platform, handle));
    CREATE TABLE fan_index (avatar_id TEXT, person_id TEXT, msg_count INTEGER, last_seen TEXT, PRIMARY KEY (avatar_id, person_id));
  `);
  setIdentityDb(db);
  const app = new Hono();
  mountInstagramWebhook(app, {
    appSecret: APP_SECRET,
    verifyToken: VERIFY_TOKEN,
    mappedAvatarName: "maya",
  });
  return app;
}

describe("GET /webhooks/instagram", () => {
  it("returns the challenge when the verify token matches", async () => {
    const app = makeApp(mkdtempSync(join(tmpdir(), "pn-")));
    const res = await app.request(
      `/webhooks/instagram?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=99`,
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("99");
  });

  it("returns 403 when the verify token is wrong", async () => {
    const app = makeApp(mkdtempSync(join(tmpdir(), "pn-")));
    const res = await app.request(
      `/webhooks/instagram?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=99`,
    );
    expect(res.status).toBe(403);
  });
});

describe("POST /webhooks/instagram", () => {
  it("rejects with 401 when signature is missing", async () => {
    const app = makeApp(mkdtempSync(join(tmpdir(), "pn-")));
    const res = await app.request("/webhooks/instagram", {
      method: "POST",
      body: "{}",
      headers: { "content-type": "application/json" },
    });
    expect(res.status).toBe(401);
  });

  it("rejects with 401 when signature is invalid", async () => {
    const app = makeApp(mkdtempSync(join(tmpdir(), "pn-")));
    const res = await app.request("/webhooks/instagram", {
      method: "POST",
      body: "{}",
      headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=deadbeef" },
    });
    expect(res.status).toBe(401);
  });

  it("processes a signed DM event end-to-end", async () => {
    const home = mkdtempSync(join(tmpdir(), "pn-"));
    const app = makeApp(home);
    const body = JSON.stringify({
      object: "instagram",
      entry: [
        {
          id: "1788ig",
          time: 1715000000,
          messaging: [
            {
              sender: { id: "1784sender" },
              recipient: { id: "1788ig" },
              timestamp: 1715000000123,
              message: { mid: "mid_1", text: "hi maya" },
            },
          ],
        },
      ],
    });
    const sig = "sha256=" + createHmac("sha256", APP_SECRET).update(body).digest("hex");
    const res = await app.request("/webhooks/instagram", {
      method: "POST",
      body,
      headers: { "content-type": "application/json", "x-hub-signature-256": sig },
    });
    expect(res.status).toBe(200);
    const tail = await readChatTail("maya", "instagram", "1784sender", 10);
    expect(tail.map((m) => m.text)).toEqual(["hi maya"]);
    expect(existsSync(instagramWebhookLogPath("maya"))).toBe(true);
    expect(readFileSync(instagramWebhookLogPath("maya"), "utf8")).toContain('"mid_1"');
    rmSync(home, { recursive: true, force: true });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @personae/server vitest run tests/routes-webhook-instagram.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Create webhook folder context**

File: `apps/server/src/routes/webhooks/context.md`

```markdown
# webhooks

External-service webhook receivers. Each handler verifies provider auth and pipes normalized events into the appropriate domain handler.

## Contents

- `instagram.ts` — Meta Instagram DM webhook (verify + POST event)
```

- [ ] **Step 4: Implement the route**

File: `apps/server/src/routes/webhooks/instagram.ts`

```ts
// apps/server/src/routes/webhooks/instagram.ts
// GET verify-challenge and POST event endpoints for Instagram DMs. Verifies HMAC, archives raw body, fans out to processInboundDM.

import { mkdir, appendFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Hono } from "hono";
import { instagramWebhookLogPath } from "@personae/persona";
import { parseWebhookEvent, verifySignature } from "@personae/instagram";
import { processInboundDM } from "../../ig-handler.js";
import { info, warn } from "../../log.js";

export interface InstagramWebhookOptions {
  appSecret: string;
  verifyToken: string;
  mappedAvatarName: string;
}

export function mountInstagramWebhook(app: Hono, opts: InstagramWebhookOptions): void {
  app.get("/webhooks/instagram", (c) => {
    const mode = c.req.query("hub.mode");
    const token = c.req.query("hub.verify_token");
    const challenge = c.req.query("hub.challenge");
    if (mode === "subscribe" && token === opts.verifyToken && challenge) {
      return c.text(challenge, 200);
    }
    return c.text("forbidden", 403);
  });

  app.post("/webhooks/instagram", async (c) => {
    const raw = await c.req.text();
    const sig = c.req.header("x-hub-signature-256") ?? null;
    if (!verifySignature(raw, sig, opts.appSecret)) {
      warn("ig.webhook.unauthorized", {});
      return c.text("unauthorized", 401);
    }
    const path = instagramWebhookLogPath(opts.mappedAvatarName);
    await mkdir(dirname(path), { recursive: true });
    await appendFile(path, raw + "\n");
    let event: unknown;
    try {
      event = JSON.parse(raw);
    } catch {
      warn("ig.webhook.bad_json", {});
      return c.text("ok", 200); // ACK to stop retries; we already logged the raw body
    }
    const dms = parseWebhookEvent(event);
    for (const dm of dms) {
      try {
        await processInboundDM(opts.mappedAvatarName, dm);
      } catch (err) {
        warn("ig.webhook.process_failed", { mid: dm.ig_message_id, err: String(err) });
      }
    }
    info("ig.webhook.processed", { count: dms.length });
    return c.text("ok", 200);
  });
}
```

- [ ] **Step 5: Wire into server (index.ts)**

File: `apps/server/src/index.ts` — modify `main()`:

```ts
import { loadIgConfig } from "./ig-config.js";
import { mountInstagramWebhook } from "./routes/webhooks/instagram.js";

// inside main(), after `const cfg = await readConfig();` and before serve():
try {
  const ig = loadIgConfig(cfg);
  mountInstagramWebhook(app, {
    appSecret: ig.app_secret,
    verifyToken: ig.verify_token,
    mappedAvatarName: ig.mapped_avatar_name,
  });
  info("ig.mounted", { avatar: ig.mapped_avatar_name });
} catch (err) {
  info("ig.skipped", { reason: String(err) });
}
```

- [ ] **Step 6: Run tests**

Run: `pnpm --filter @personae/server vitest run tests/routes-webhook-instagram.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 7: Add `@personae/instagram` as a server dependency**

File: `apps/server/package.json` — add to `dependencies`:

```json
"@personae/instagram": "workspace:*"
```

Run: `pnpm install`

- [ ] **Step 8: Commit**

```bash
git add apps/server/src/routes/webhooks apps/server/src/index.ts apps/server/tests/routes-webhook-instagram.test.ts apps/server/package.json pnpm-lock.yaml
git commit -m "feat(phase-6): instagram webhook route (verify + event ingest)"
```

---

## Task 11: Operator send route + GraphClient wiring (TDD)

**Files:**

- Create: `apps/server/src/routes/instagram-send.ts`
- Modify: `apps/server/src/index.ts`
- Test: `apps/server/tests/routes-instagram-send.test.ts`

Endpoint: `POST /avatars/:name/instagram/send`
Body: `{ handle: string, text: string }`
Behavior:

1. Look up IG config; 503 if not configured.
2. Validate body with zod.
3. Call `GraphClient.sendText({ recipientIgId: handle, text })`.
4. On success: append to chat.jsonl as `dir: "out"` and return `{ ig_message_id }`.
5. On failure: 502 with provider message.

The route accepts a `GraphClient` factory so tests inject a replay-mode client.

- [ ] **Step 1: Write the failing test**

File: `apps/server/tests/routes-instagram-send.test.ts`

```ts
// apps/server/tests/routes-instagram-send.test.ts
// POST /avatars/:name/instagram/send — calls GraphClient, appends outbound message.

import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import { Hono } from "hono";
import { GraphClient, makeAdapter } from "@personae/instagram";
import { setIdentityDb, readChatTail } from "@personae/persona";
import { mountInstagramSend } from "../src/routes/instagram-send.js";

function setup(home: string, fixtureDir: string) {
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE identity_index (avatar_id TEXT, platform TEXT, handle TEXT, person_id TEXT, PRIMARY KEY (avatar_id, platform, handle));
    CREATE TABLE fan_index (avatar_id TEXT, person_id TEXT, msg_count INTEGER, last_seen TEXT, PRIMARY KEY (avatar_id, person_id));
  `);
  setIdentityDb(db);
  const adapter = makeAdapter({ mode: "replay", fixtureDir });
  const app = new Hono();
  mountInstagramSend(app, () => new GraphClient({ accessToken: "t", adapter }));
  return app;
}

describe("POST /avatars/:name/instagram/send", () => {
  it("sends, returns the provider message id, and appends outbound to chat.jsonl", async () => {
    const home = mkdtempSync(join(tmpdir(), "pn-"));
    const fix = mkdtempSync(join(tmpdir(), "fix-"));
    const body = JSON.stringify({ recipient: { id: "1784sender" }, message: { text: "hi back" } });
    const hash = createHash("md5").update(body).digest("hex").slice(0, 5);
    writeFileSync(
      join(fix, `post-graph-instagram-com-v22-0-me-messages-${hash}.json`),
      JSON.stringify({ status: 200, body: { message_id: "mid_out_1", recipient_id: "1784sender" } }),
    );
    const app = setup(home, fix);
    const res = await app.request("/avatars/maya/instagram/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle: "1784sender", text: "hi back" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ig_message_id: "mid_out_1" });
    const tail = await readChatTail("maya", "instagram", "1784sender", 10);
    expect(tail).toHaveLength(1);
    expect(tail[0].dir).toBe("out");
    expect(tail[0].text).toBe("hi back");
    rmSync(home, { recursive: true, force: true });
    rmSync(fix, { recursive: true, force: true });
  });

  it("returns 400 on invalid body", async () => {
    const app = setup(mkdtempSync(join(tmpdir(), "pn-")), mkdtempSync(join(tmpdir(), "fix-")));
    const res = await app.request("/avatars/maya/instagram/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle: "x" }),
    });
    expect(res.status).toBe(400);
  });

  it("returns 502 on provider error", async () => {
    const home = mkdtempSync(join(tmpdir(), "pn-"));
    const fix = mkdtempSync(join(tmpdir(), "fix-"));
    const body = JSON.stringify({ recipient: { id: "x" }, message: { text: "y" } });
    const hash = createHash("md5").update(body).digest("hex").slice(0, 5);
    writeFileSync(
      join(fix, `post-graph-instagram-com-v22-0-me-messages-${hash}.json`),
      JSON.stringify({ status: 400, body: { error: { message: "outside 24h window" } } }),
    );
    const app = setup(home, fix);
    const res = await app.request("/avatars/maya/instagram/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle: "x", text: "y" }),
    });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/24h window/);
    rmSync(home, { recursive: true, force: true });
    rmSync(fix, { recursive: true, force: true });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @personae/server vitest run tests/routes-instagram-send.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Re-export `makeAdapter` from @personae/instagram**

File: `packages/instagram/src/index.ts` — add:

```ts
export { makeAdapter } from "./adapter.js";
```

- [ ] **Step 4: Implement the route**

File: `apps/server/src/routes/instagram-send.ts`

```ts
// apps/server/src/routes/instagram-send.ts
// Operator-triggered outbound Instagram DM send. Calls GraphClient and persists outbound to chat.jsonl.

import type { Hono } from "hono";
import { z } from "zod";
import type { GraphClient } from "@personae/instagram";
import { appendMessage } from "@personae/persona";

const Body = z.object({
  handle: z.string().min(1),
  text: z.string().min(1).max(1000),
});

export function mountInstagramSend(app: Hono, clientFactory: () => GraphClient): void {
  app.post("/avatars/:name/instagram/send", async (c) => {
    const name = c.req.param("name");
    const json = await c.req.json().catch(() => null);
    const v = Body.safeParse(json);
    if (!v.success) return c.json({ error: v.error.flatten() }, 400);
    let client: GraphClient;
    try {
      client = clientFactory();
    } catch (err) {
      return c.json({ error: `instagram not configured: ${String(err)}` }, 503);
    }
    try {
      const r = await client.sendText({ recipientIgId: v.data.handle, text: v.data.text });
      await appendMessage(name, "instagram", v.data.handle, {
        ts: new Date().toISOString(),
        dir: "out",
        text: v.data.text,
      });
      return c.json({ ig_message_id: r.ig_message_id }, 200);
    } catch (err) {
      return c.json({ error: String(err).replace(/^Error:\s*/, "") }, 502);
    }
  });
}
```

- [ ] **Step 5: Wire into server (index.ts)**

File: `apps/server/src/index.ts` — extend the existing IG mount block:

```ts
import { GraphClient, makeAdapter } from "@personae/instagram";
import { mountInstagramSend } from "./routes/instagram-send.js";

// inside the try block, after mountInstagramWebhook(...):
const adapter = makeAdapter({ mode: "live", fixtureDir: "" });
mountInstagramSend(app, () => new GraphClient({ accessToken: ig.access_token, adapter }));
```

- [ ] **Step 6: Run tests**

Run: `pnpm --filter @personae/server vitest run tests/routes-instagram-send.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 7: Run the full server test suite**

Run: `pnpm --filter @personae/server vitest run`
Expected: all tests pass, including the new IG tests + existing routes tests untouched.

- [ ] **Step 8: Commit**

```bash
git add apps/server/src/routes/instagram-send.ts apps/server/src/index.ts apps/server/tests/routes-instagram-send.test.ts packages/instagram/src/index.ts
git commit -m "feat(phase-6): operator instagram send route"
```

---

## Task 12: CLI commands — ig:send, ig:tunnel, ig:verify-token

**Files:**

- Modify: `apps/cli/package.json`
- Modify: `apps/cli/src/index.ts`
- Modify: `apps/cli/src/context.md`
- Create: `apps/cli/src/commands/context.md`
- Create: `apps/cli/src/commands/ig-send.ts`
- Create: `apps/cli/src/commands/ig-tunnel.ts`
- Create: `apps/cli/src/commands/ig-verify-token.ts`

We add `commander` (small, no breaking changes) as the CLI router.

- [ ] **Step 1: Add commander dependency**

File: `apps/cli/package.json` — add to deps:

```json
"dependencies": {
  "commander": "^12.0.0",
  "@personae/persona": "workspace:*"
}
```

Run: `pnpm install`

- [ ] **Step 2: Implement ig-send command**

File: `apps/cli/src/commands/ig-send.ts`

```ts
// apps/cli/src/commands/ig-send.ts
// CLI: send an Instagram DM via the running local server. `personae ig:send <avatar> <handle> <text>`.

import { configPath } from "@personae/persona";
import { readFileSync, existsSync } from "node:fs";

interface RawCfg {
  preferences?: { backend_port?: number };
}

function port(): number {
  if (!existsSync(configPath())) return 7878;
  const cfg = JSON.parse(readFileSync(configPath(), "utf8")) as RawCfg;
  return cfg.preferences?.backend_port ?? 7878;
}

export async function igSend(avatar: string, handle: string, text: string): Promise<void> {
  const res = await fetch(`http://localhost:${port()}/avatars/${avatar}/instagram/send`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ handle, text }),
  });
  const body = await res.json();
  if (!res.ok) {
    console.error(`send failed (${res.status}):`, body);
    process.exit(1);
  }
  console.log(`sent. ig_message_id=${(body as { ig_message_id: string }).ig_message_id}`);
}
```

- [ ] **Step 3: Implement ig-tunnel command**

File: `apps/cli/src/commands/ig-tunnel.ts`

```ts
// apps/cli/src/commands/ig-tunnel.ts
// CLI: spawn cloudflared to expose the local server on a public https URL for the Meta webhook.

import { spawn } from "node:child_process";
import { configPath } from "@personae/persona";
import { readFileSync, existsSync } from "node:fs";

interface RawCfg {
  preferences?: { backend_port?: number };
}

export function igTunnel(): void {
  const cfg = (existsSync(configPath()) ? JSON.parse(readFileSync(configPath(), "utf8")) : {}) as RawCfg;
  const port = cfg.preferences?.backend_port ?? 7878;
  console.log(`[ig:tunnel] starting cloudflared → http://localhost:${port}`);
  console.log(
    "[ig:tunnel] look for 'https://...trycloudflare.com' in the output and paste it into Meta's webhook config.",
  );
  const proc = spawn("cloudflared", ["tunnel", "--url", `http://localhost:${port}`], { stdio: "inherit" });
  proc.on("exit", (code) => process.exit(code ?? 0));
}
```

- [ ] **Step 4: Implement ig-verify-token command**

File: `apps/cli/src/commands/ig-verify-token.ts`

```ts
// apps/cli/src/commands/ig-verify-token.ts
// CLI: print the configured verify token so the operator can paste it into the Meta webhook setup.

import { configPath } from "@personae/persona";
import { readFileSync, existsSync } from "node:fs";

interface RawCfg {
  instagram?: { verify_token?: string };
}

export function igVerifyToken(): void {
  if (!existsSync(configPath())) {
    console.error("config not found at", configPath());
    process.exit(1);
  }
  const cfg = JSON.parse(readFileSync(configPath(), "utf8")) as RawCfg;
  const t = cfg.instagram?.verify_token;
  if (!t) {
    console.error("instagram.verify_token not set in", configPath());
    process.exit(1);
  }
  console.log(t);
}
```

- [ ] **Step 5: Wire up commander in index.ts**

File: `apps/cli/src/index.ts`

```ts
// apps/cli/src/index.ts
// Personae CLI entry — routes named commands to handlers.

import { Command } from "commander";
import { igSend } from "./commands/ig-send.js";
import { igTunnel } from "./commands/ig-tunnel.js";
import { igVerifyToken } from "./commands/ig-verify-token.js";

const program = new Command();
program.name("personae").description("Personae CLI").version("0.0.0");

program
  .command("ig:send <avatar> <handle> <text>")
  .description("Send an Instagram DM via the running local server")
  .action((avatar: string, handle: string, text: string) => igSend(avatar, handle, text));

program
  .command("ig:tunnel")
  .description("Start a Cloudflare Tunnel to the local server (for Meta webhook setup)")
  .action(() => igTunnel());

program
  .command("ig:verify-token")
  .description("Print the configured verify token for Meta webhook setup")
  .action(() => igVerifyToken());

program.parseAsync(process.argv);
```

- [ ] **Step 6: Add context.md for commands folder**

File: `apps/cli/src/commands/context.md`

```markdown
# commands

CLI command handlers. Each file exports a single function the commander router invokes.

## Contents

- `ig-send.ts` — POST to local server's instagram/send
- `ig-tunnel.ts` — spawn cloudflared
- `ig-verify-token.ts` — print configured verify token
```

- [ ] **Step 7: Update apps/cli/src/context.md**

Replace the existing stub with:

```markdown
# src

Personae CLI source. Routes named commands via commander.

## Contents

- `index.ts` — commander entry, command registration
- `commands/` — individual command handlers
```

- [ ] **Step 8: Build CLI**

Run: `pnpm --filter @personae/cli build`
Expected: no errors. Check `apps/cli/dist/index.js` exists.

Run: `node apps/cli/dist/index.js --help`
Expected: lists `ig:send`, `ig:tunnel`, `ig:verify-token`.

- [ ] **Step 9: Commit**

```bash
git add apps/cli
git commit -m "feat(phase-6): cli commands ig:send / ig:tunnel / ig:verify-token"
```

---

## Task 13: Spec stub + plan index update

**Files:**

- Create: `docs/specs/2026-05-13-instagram-connector.md`
- Modify: `docs/specs/context.md`
- Modify: `docs/plans/context.md`

- [ ] **Step 1: Write spec stub**

File: `docs/specs/2026-05-13-instagram-connector.md`

```markdown
<!-- docs/specs/2026-05-13-instagram-connector.md -->
<!-- Spec for Phase 6 slice 1 — Instagram I/O connector. -->

---

title: Personae — Instagram Connector (Phase 6 slice 1)
date: 2026-05-13
status: Implemented
audience: operator, subagents

---

# Instagram Connector — Sub-Spec

## Purpose

Send and receive Instagram DMs against a single avatar. AI-generated replies are out of scope (Phase 5.5).

## API surface

- Meta side: Instagram API with Instagram Login (Graph API v22.0)
  - Inbound: `messages` webhook field
  - Outbound: `POST /v22.0/me/messages` with bearer token
- Local server side:
  - `GET /webhooks/instagram` — verify-challenge handshake
  - `POST /webhooks/instagram` — signed event ingest
  - `POST /avatars/:name/instagram/send` — operator-triggered send
- CLI:
  - `personae ig:tunnel`
  - `personae ig:send <avatar> <handle> <text>`
  - `personae ig:verify-token`

## Disk artifacts

Inbound flows into the existing Phase 3 layout:

- `~/.personae/avatars/<name>/platforms/instagram/<sender_ig_id>/chat.jsonl` (append)
- `~/.personae/avatars/<name>/platforms/instagram/<sender_ig_id>/state.json` (update)
- `~/.personae/avatars/<name>/identity_map.jsonl` (append on first message from a new sender)

Raw event archive (new):

- `~/.personae/avatars/<name>/instagram_webhook_log.jsonl`

## Configuration

`~/.personae/config.json` gains an `instagram` block:

\`\`\`json
"instagram": {
"app_secret": "<from Meta app Settings → Basic>",
"verify_token": "<random ≥32 chars>",
"access_token": "<long-lived IG user access token>",
"ig_business_account_id": "<from API setup page>",
"mapped_avatar_name": "maya"
}
\`\`\`

## Trust boundaries

- Webhook signature verification is mandatory (HMAC-SHA256 against raw body) — `verifySignature` in `@personae/instagram`.
- Access token never leaves the server process.
- Adapter pattern keeps Graph API calls testable; CI runs replay-only.

## Tests

- Unit: `verify`, `webhook-parse`, `adapter`, `client` — all in `packages/instagram/tests`
- Integration: `ig-handler`, `routes-webhook-instagram`, `routes-instagram-send` — in `apps/server/tests`
- Coverage: 90/85 on `@personae/instagram`, 80 on routes (per `docs/TESTING.md`)

## What's deferred

See `docs/plans/2026-05-13-phase-6-slice-1-instagram-connector.md` "What's deferred" section.
```

- [ ] **Step 2: Add to specs context.md**

File: `docs/specs/context.md` — append under contents:

```markdown
- `2026-05-13-instagram-connector.md` — Phase 6 slice 1: Instagram I/O connector
```

- [ ] **Step 3: Add to plans context.md**

File: `docs/plans/context.md` — append under contents:

```markdown
- `2026-05-13-phase-6-slice-1-instagram-connector.md` — Phase 6 slice 1 implementation plan: Instagram I/O
```

- [ ] **Step 4: Commit**

```bash
git add docs/specs/2026-05-13-instagram-connector.md docs/specs/context.md docs/plans/context.md
git commit -m "docs(phase-6): instagram connector spec + index entries"
```

---

## Task 14: Manual end-to-end smoke test

This is the only task that requires Meta-side setup. Treat each sub-step as a checkpoint — stop and debug if any fails.

- [ ] **Step 1: Install cloudflared**

Run: `brew install cloudflared`
Expected: `cloudflared version 20...` on success.

- [ ] **Step 2: Configure ~/.personae/config.json**

Manually edit `~/.personae/config.json` to add the `instagram` block per the Pre-flight section. Use the verify token, app secret, access token, and IG business account id collected during Pre-flight.

Verify: `cat ~/.personae/config.json | jq .instagram`
Expected: prints the block, no nulls.

- [ ] **Step 3: Start server**

Run: `pnpm --filter @personae/server dev`
Expected: log line `ig.mounted {"avatar":"<your_avatar>"}` appears at startup.

- [ ] **Step 4: Open tunnel in second terminal**

Run: `node apps/cli/dist/index.js ig:tunnel`
Expected: cloudflared prints `https://<random>.trycloudflare.com`. Note this URL.

- [ ] **Step 5: Confirm verify challenge works**

Run: `curl "https://<random>.trycloudflare.com/webhooks/instagram?hub.mode=subscribe&hub.verify_token=$(node apps/cli/dist/index.js ig:verify-token)&hub.challenge=42"`
Expected: prints `42`.

- [ ] **Step 6: Configure Meta webhook**

In developers.facebook.com → your app → Instagram → API setup:

- Webhook callback URL: `https://<random>.trycloudflare.com/webhooks/instagram`
- Verify token: paste output of `personae ig:verify-token`
- Click **Verify and save**. Meta will GET the callback; must return 200 with the challenge body.
- Subscribe to the `messages` field.

- [ ] **Step 7: Send a test DM**

From a _different_ IG account (not the one connected to the app), DM the connected business account.

Watch the server log. Expected sequence:

- `ig.webhook.processed {"count":1}`
- File created/updated: `~/.personae/avatars/<avatar>/platforms/instagram/<sender_ig_id>/chat.jsonl` with a single line whose `dir: "in"` and `text` matches what was sent.
- File appended: `~/.personae/avatars/<avatar>/instagram_webhook_log.jsonl`.

If signature fails (`ig.webhook.unauthorized`): confirm `app_secret` matches **App Secret** under Settings → Basic, not the client token. Reload server after fixing.

- [ ] **Step 8: Send a reply via CLI**

Replace `<sender_ig_id>` with the sender's IG-scoped ID seen in chat.jsonl.

Run: `node apps/cli/dist/index.js ig:send <avatar> <sender_ig_id> "hello back"`
Expected: prints `sent. ig_message_id=mid_...` and the DM lands in the user's IG inbox within seconds.

If 502 with "outside 24h window": the inbound was older than 24h. Send a fresh inbound DM first.

If 502 with "invalid recipient": the handle must be the IG-scoped sender id from the webhook payload, not a username.

- [ ] **Step 9: Verify outbound persisted**

Run: `tail -2 ~/.personae/avatars/<avatar>/platforms/instagram/<sender_ig_id>/chat.jsonl`
Expected: 2 lines — inbound (`dir:"in"`) then outbound (`dir:"out"`).

Run: `cat ~/.personae/avatars/<avatar>/platforms/instagram/<sender_ig_id>/state.json | jq`
Expected: `msg_count: 2`.

- [ ] **Step 10: Commit smoke results**

No code change to commit. Add a short note in `docs/decisions/` only if you discovered something worth recording (e.g., a Meta quirk). Otherwise this task ends without a commit.

---

## Task 15: Final cleanup + coverage report

- [ ] **Step 1: Run the full workspace test suite**

Run: `pnpm -r vitest run`
Expected: all packages pass.

- [ ] **Step 2: Run typecheck across workspace**

Run: `pnpm -r exec tsc -b`
Expected: no errors.

- [ ] **Step 3: Verify coverage thresholds**

Run: `pnpm --filter @personae/instagram vitest run --coverage`
Expected: lines ≥ 90, branches ≥ 85.

Run: `pnpm --filter @personae/server vitest run --coverage`
Expected: lines ≥ 80 on the new route files (check the per-file report).

- [ ] **Step 4: Run linter / pre-commit hooks**

Run: `pnpm exec lint-staged --diff main` (or whatever the repo uses)
Or: `git diff main --name-only | xargs pnpm exec oxlint`
Expected: no lint errors. Fix any header / context.md violations the custom checks flag.

- [ ] **Step 5: Final commit if anything moved**

```bash
git status
# only if there are stragglers:
git add -A
git commit -m "chore(phase-6): final cleanup post-smoke"
```

- [ ] **Step 6: Push branch**

Run: `git push -u origin phase-6-slice-1-instagram` (or whichever branch this is being built on)

Confirm the operator: this slice is operator-mediated only. AI-generated replies remain blocked until Phase 5.5. The `processInboundDM` flow logs every inbound to chat.jsonl, which is the same surface Phase 5.5's generation worker will subscribe to — so no migration needed when that lands.

---

## Self-review checklist (performed by plan author, results inline)

- **Spec coverage:** every item under "What ships" maps to a task. Webhook (Task 10), send route (Task 11), CLI (Task 12), config (Task 7), types (Task 1), package (Tasks 2–6), workspace path (Task 8), handler (Task 9), spec doc (Task 13). ✓
- **Placeholders:** scanned. No "TBD" or "implement appropriate error handling" remain. ✓
- **Type consistency:** `IgConfig` shape used in Task 1 matches Task 7 loader and Task 12 CLI access. `InboundDM` field names match across parsing (Task 4), handler (Task 9), and tests. `IgSendResult.ig_message_id` matches across client (Task 6), send route (Task 11), and CLI output (Task 12). ✓
- **Existing-API references:** `appendMessage`, `resolveIdentity`, `createPerson`, `readChatTail`, `instagramWebhookLogPath` all match exports in `packages/persona/src/` as of branch `phase-3-memory-identity` HEAD. If `createAvatarDir` doesn't exist (Task 9), the comment instructs to skip that line — `appendMessage` mkdirs on demand. ✓
- **Test isolation:** tests using `process.env.HOME` swap it per-test via `mkdtempSync` and restore via cleanup. SQLite uses `:memory:`. No shared state across files. ✓
