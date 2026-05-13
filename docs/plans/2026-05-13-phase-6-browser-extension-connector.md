<!-- docs/plans/2026-05-13-phase-6-browser-extension-connector.md -->
<!-- Phase 6 — Browser-extension-based platform connector (supersedes the Graph API plan). -->

# Phase 6 — Browser Extension Connector Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Supersedes:** `2026-05-13-phase-6-slice-1-instagram-connector.md` (Graph API approach). The Meta API path required Business app review and long-lived access tokens that the operator chose not to pursue. This plan replaces it with a local-only browser-extension adapter that piggybacks on the operator's already-logged-in web sessions.

> **AMENDMENT 2026-05-13 — Target page is Meta Business Suite, not instagram.com.** Originally this plan scraped `instagram.com/direct/*`; the operator switched the target to `https://business.facebook.com/latest/inbox/all/?business_id=…&asset_id=…` (Meta Business Suite unified inbox). That surface is strictly better for personae:
>
> 1. **Three platforms, one DOM.** Business Suite shows Instagram DMs + Facebook Page DMs + WhatsApp messages in the same inbox. One content script + one selector set covers all three. The WS `platform` field becomes runtime-detected per conversation from the channel badge Business Suite renders next to each thread.
> 2. **More stable DOM.** Business Suite is a designed-for-business surface that ships UI changes through a managed release train — far slower-moving than consumer instagram.com.
> 3. **Clearer authorization scope.** The operator is signed into a business they own; scraping their own business inbox is grey-zone-but-defensible (own data, own session), whereas scraping a consumer IG profile feed is plainly TOS-adverse.
>
> **Deltas vs. the plan body below — apply these as you implement:**
>
> | Plan body says                                                                                    | Implement as                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
> | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
> | `content_scripts.matches: ["https://www.instagram.com/direct/*"]` (Task 5, manifest.json)         | `["https://business.facebook.com/latest/inbox/*"]`                                                                                                                                                                                                                                                                                                                                                                                                                         |
> | `host_permissions: ["https://www.instagram.com/*", ...]` (Task 5, manifest.json)                  | `["https://business.facebook.com/*", "http://127.0.0.1:7878/*"]`                                                                                                                                                                                                                                                                                                                                                                                                           |
> | File `extension/src/content/instagram.ts` (Tasks 5, 6, 8)                                         | Rename to `extension/src/content/business-suite.ts`. Update all imports/references.                                                                                                                                                                                                                                                                                                                                                                                        |
> | Test fixtures `extension/tests/__fixtures__/ig-thread-*.html` (Task 6 Step 2)                     | Capture from Business Suite's open-conversation pane, not from instagram.com. Steps below.                                                                                                                                                                                                                                                                                                                                                                                 |
> | `chrome.tabs.query({ url: "https://www.instagram.com/direct/*" })` (Task 5 Step 7, Task 8 Step 5) | `chrome.tabs.query({ url: "https://business.facebook.com/latest/inbox/*" })`                                                                                                                                                                                                                                                                                                                                                                                               |
> | Platform enum `z.enum(["instagram"])` in `messages.ts` (Task 2 Step 3)                            | `z.enum(["instagram", "facebook", "whatsapp"])`. The InboundDmMsg's `platform` is now set per-message by the content script (detected from the channel badge), not hard-coded.                                                                                                                                                                                                                                                                                             |
> | Pre-flight Step 3 (IG account reachable)                                                          | "Confirm you can open the Business Suite inbox at `https://business.facebook.com/latest/inbox/all/?business_id=<your_id>&asset_id=<your_asset>` and click into at least one conversation."                                                                                                                                                                                                                                                                                 |
> | Hard-coded `"instagram"` platform in `processInboundDM`, send route, and CLI (Tasks 7, 9)         | Take `platform` from the inbound message and use it consistently. The chat.jsonl path becomes `platforms/<platform>/<handle>/chat.jsonl` automatically because `platform-thread.ts` already accepts any `Platform` value (`Platform = "instagram" \| "telegram" \| "x" \| "gmail" \| "discord" \| "playground" \| "cli"` in `packages/types/src/ids.ts` — extend that union with `"facebook" \| "whatsapp"` as a one-line addition in a tiny preliminary task).            |
> | CLI command `ig:reply` (Task 9 Step 4)                                                            | Keep the name `ig:reply` for now but extend its signature: `personae reply <avatar> <platform> <handle> <text>` (so it covers FB/WA too). Internal route changes from `/avatars/:name/instagram/send` → `/avatars/:name/dm/:platform/send`.                                                                                                                                                                                                                                |
> | "Selectors are anchored on ARIA + structural" guidance (Task 6 prose)                             | Same approach; capture fixtures from Business Suite. Key landmarks in Business Suite as of 2026-05-13: conversation list is the LEFT pane; opened thread is the CENTER pane with composer at bottom; per-conversation channel is shown as a small icon/badge next to the contact name in the conversation header. The selector for "platform of the currently-open thread" anchors on that header badge's `aria-label` (values like `Instagram`, `Messenger`, `WhatsApp`). |
>
> **One new task between Task 1 and Task 2:** Extend the `Platform` union in `packages/types/src/ids.ts` to add `"facebook" \| "whatsapp"`. Run a typecheck (`pnpm -r exec tsc -b`); fix any switch-statement exhaustiveness errors that appear (mainly in identity / platform-thread code). Commit as a separate change before starting Task 2.
>
> **One new helper in selectors.ts (Task 6):** `readChannelOfOpenThread(): "instagram" | "facebook" | "whatsapp" | null` — reads the header badge `aria-label` (or, if Business Suite changes that, the icon's title text). Falls through to `null` if ambiguous; the observer skips messages until a channel is detected, logging once.
>
> Everything else in the plan — WS protocol, HMAC auth, server bridge, identity layer integration, Claude-CLI replier, loop-prevention marker, MutationObserver pattern, milestones A→D — is unchanged.

**Goal:** Ship a Chrome (Manifest V3) extension and a matching local server bridge that, together, let a personae avatar receive and send Instagram DMs through the operator's own logged-in IG web session — with no Meta API keys, no app review, no Page connection. Inbound DMs land in the existing Phase 3 `chat.jsonl` + `state.json`. Outbound replies are produced by a local Claude CLI invocation parameterised by the avatar's persona/voice/people files and posted back via DOM injection in the extension. The same architecture extends in later slices to Telegram Web, X.com, and Gmail — the IG content script is just one adapter.

**Architecture:**

```
┌─────────────────────────────────────────────────────────────────┐
│ User's Chrome (MV3 extension installed unpacked)                │
│                                                                 │
│  Tab: instagram.com/direct/...                                  │
│  ┌──────────────────────────────┐    ┌────────────────────────┐ │
│  │ content/instagram.ts          │    │ background/index.ts    │ │
│  │  - MutationObserver on DMs    │◄──►│  WS client →           │ │
│  │  - Reads inbound text         │    │   ws://127.0.0.1:7878  │ │
│  │  - Types & sends outbound     │    │   (auto-reconnect)     │ │
│  └──────────────────────────────┘    │  Routes msgs to active │ │
│                                       │  IG tab via chrome.tabs │ │
│                                       └────────┬───────────────┘ │
└──────────────────────────────────────────────┼──────────────────┘
                                                │ WebSocket
                                                ▼
┌─────────────────────────────────────────────────────────────────┐
│ apps/server (Hono + @hono/node-ws)                              │
│  ┌──────────────────────────┐                                    │
│  │ /ws/extension            │ ◄── shared-secret auth on connect  │
│  │  - inbound_dm  → handler │                                    │
│  │  - send_result → ack     │                                    │
│  │  - emits: outbound_reply │                                    │
│  └────────────┬─────────────┘                                    │
│               ▼                                                  │
│  ┌──────────────────────────┐                                    │
│  │ ig-handler.ts            │  identity_map + chat.jsonl         │
│  │  (Phase 3 storage, reused)                                    │
│  └────────────┬─────────────┘                                    │
│               ▼                                                  │
│  ┌──────────────────────────┐                                    │
│  │ claude-replier.ts        │  spawn `claude -p "<prompt>"`      │
│  │  (uses local Claude CLI  │  return text                       │
│  │   — no API key needed)   │                                    │
│  └────────────┬─────────────┘                                    │
│               ▼                                                  │
│        push outbound_reply back over WS                          │
└─────────────────────────────────────────────────────────────────┘
```

**Tech Stack:** TypeScript everywhere. Server adds `@hono/node-ws` for WebSocket. Extension built with `vite` + `@crxjs/vite-plugin` (MV3 friendly). React only in the popup (re-uses repo's React 19 setup). Test runner: `vitest` for both server and extension unit/parse code; manual operator smoke for the DOM injection paths. Reply generation: shells out to the `claude` CLI (`anthropic-claude-code`) the operator already uses — zero additional auth.

**Phase positioning:** This is Phase 6 (real-platform connectors) per `docs/plans/MASTER_PLAN.md`. Because the extension exposes raw DM text and we control reply generation via local Claude CLI, this slice can ship AI-generated replies _without_ waiting for the formal Phase 5.5 Generation Engine — Phase 5.5 will later replace the inline `claude -p` call with the canonical generation pipeline (prompt caching, golden tests, voice rules). The interface between the connector and the replier is a single function (`generateReply(ctx) → string`) so swapping is a 5-minute change later.

**Slicing:** This plan ships in 4 milestones (A → D). Each milestone is independently demoable. The plan author recommends merging after each milestone rather than waiting for D.

| Milestone                     | Demo                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| A — Pairing + WS handshake    | Server up, extension installed, popup shows "Connected to personae".                                                                             |
| B — Inbound capture           | Send a DM to your IG account from another phone → it appears in `~/.personae/avatars/<name>/platforms/instagram/<sender>/chat.jsonl` within ~1s. |
| C — Operator-drafted outbound | Run `personae ig:reply <avatar> <sender> "hi back"` → extension types it into the IG thread and clicks Send → DM lands on recipient's phone.     |
| D — Auto-reply via Claude CLI | Inbound DM arrives → server invokes `claude -p` with persona context → reply auto-sent through extension. Toggle on/off per avatar.              |

**What's deferred (explicit non-goals):**

- Telegram Web / X / Gmail content scripts (same architecture, different DOM — slice 2)
- Firefox / Safari extension build (Chrome-only for v1)
- Media DMs (images, voice, video). Inbound media is recorded with `text: "[media]"`; outbound only sends text.
- Group DMs. Only 1-on-1 threads. Group threads are detected and skipped.
- IG comment replies, story replies, mentions. DMs only.
- HIL approval queue / per-message review before send (Phase 4)
- Prompt-caching, golden tests, voice rules enforcement on replies — those are Phase 5.5's job
- Fact extraction / memory updates from inbound messages — Phase 5.5
- Multi-avatar routing on a single browser (Phase 6 slice 2 — first version assumes 1 IG account = 1 avatar)
- Replay/record adapter for Claude CLI in tests — slice 2 (in tests we mock `claude-replier` with a fake function)

**Non-trivial design decisions documented up front:**

1. **WebSocket over HTTP polling.** Lower latency, server can push outbound without the extension polling, and the connection itself doubles as a health signal. Auto-reconnect with exponential backoff in the extension service worker.
2. **Shared-secret auth on first pair.** The server generates a 32-byte secret on first launch, prints it once to the terminal and writes it to `~/.personae/extension_secret`. The operator pastes it into the extension's popup. Every WS message includes an HMAC over `{seq, payload}` using that secret. Prevents random localhost callers from talking to the bridge.
3. **Loop prevention via marker.** When the extension sends a reply, it appends an invisible marker (zero-width-space `​` once at the end) to the text. The DOM observer recognises and ignores any inbound message that contains this exact marker — that prevents the bot replying to itself when the message it just sent re-renders into the thread.
4. **Per-thread cursor.** The content script keeps a `Set<string>` of message DOM IDs (or, lacking stable IDs, a hash of `(timestamp, sender, text)`) it has already forwarded to the server. Re-renders don't duplicate forwarded messages.
5. **Claude CLI vs Anthropic SDK.** We shell out to the `claude` CLI because the operator is already authenticated. We capture stdout and treat it as the reply. The shell-out lives in one file (`claude-replier.ts`) and is the only place to swap when Phase 5.5 lands.
6. **DOM strategy: ARIA + structural, not CSS classes.** Instagram's class names are hashed and change. We anchor on `role="dialog"`, `aria-label="Messages"`, `[contenteditable="true"]`, and `aria-label="Send"`. When IG ships UI changes, only `extension/src/content/instagram.ts` selectors need updating.
7. **Server runs WS on the same port as the HTTP routes.** Hono + `@hono/node-ws` shares one listener (`localhost:7878`). The extension dials `ws://127.0.0.1:7878/ws/extension`. No new port to manage.

---

## Pre-flight (operator side, ~5 min, no API tokens)

1. Confirm Chrome (or any Chromium browser) is installed.
2. Confirm `claude` CLI is on PATH and authenticated:
   ```bash
   which claude && claude --version
   echo "hi" | claude -p "respond with the single word: ok"
   ```
   Expected: prints `ok` (or similar). If `claude` is missing, install Claude Code first.
3. Confirm IG account is reachable in a browser tab: <https://instagram.com/direct/inbox/> shows your DM list.

That's it. No Meta dev portal, no tokens, no Page setup.

---

## File additions / modifications

```
extension/                                              (NEW top-level)
├── package.json                          (new)         @personae/extension
├── tsconfig.json                         (new)
├── vite.config.ts                        (new)         @crxjs/vite-plugin for MV3 build
├── manifest.json                         (new)         MV3 manifest
├── context.md                            (new)         feature template
├── icons/                                (new)         16/48/128 png placeholders
├── src/
│   ├── context.md                        (new)
│   ├── background/
│   │   ├── context.md                    (new)
│   │   ├── index.ts                      (new)         service worker entry
│   │   ├── ws-client.ts                  (new)         auto-reconnecting WS
│   │   └── tab-router.ts                 (new)         route msgs to the IG tab
│   ├── content/
│   │   ├── context.md                    (new)
│   │   ├── instagram.ts                  (new)         IG content script entry
│   │   ├── dom-observer.ts               (new)         MutationObserver → InboundDM
│   │   ├── dom-injector.ts               (new)         type & send reply
│   │   └── selectors.ts                  (new)         ARIA-based selectors, single source
│   ├── popup/
│   │   ├── context.md                    (new)
│   │   ├── index.html                    (new)
│   │   ├── popup.tsx                     (new)         status, pairing form
│   │   └── popup.css                     (new)
│   └── shared/
│       ├── context.md                    (new)
│       ├── messages.ts                   (new)         re-export WS msg types
│       └── storage.ts                    (new)         chrome.storage helpers
└── tests/
    ├── context.md                        (new)
    ├── dom-observer.test.ts              (new, TDD with jsdom fixtures)
    ├── dom-injector.test.ts              (new, TDD with jsdom)
    └── selectors.test.ts                 (new, TDD)

packages/extension-bridge/                              (NEW package)
├── package.json                          (new)         @personae/extension-bridge
├── tsconfig.json                         (new)
├── context.md                            (new)
├── src/
│   ├── context.md                        (new)
│   ├── index.ts                          (new)         exports
│   ├── messages.ts                       (new)         discriminated-union WS message types
│   ├── auth.ts                           (new)         HMAC sign/verify helpers
│   └── secret.ts                         (new)         secret generation + persistence
└── tests/
    ├── context.md                        (new)
    ├── auth.test.ts                      (new, TDD)
    └── messages.test.ts                  (new, TDD — runtime validators)

apps/server/src/
├── ws/                                                 (new folder)
│   ├── context.md                        (new)
│   ├── extension-bridge.ts               (new)         WS handler + connection registry
│   └── outbound-queue.ts                 (new)         pending replies awaiting an extension
├── routes/
│   └── extension-pairing.ts              (new)         GET/POST pairing endpoints
├── ig-handler.ts                         (new)         InboundDM → identity + chat.jsonl + reply trigger
├── claude-replier.ts                     (new)         spawn `claude -p`, return text
├── config.ts                             (modified)    + `extension` block (auto-reply toggles)
├── index.ts                              (modified)    mount WS + pairing + handler

apps/server/tests/
├── ws-extension-bridge.test.ts           (new, TDD)
├── outbound-queue.test.ts                (new, TDD)
├── routes-extension-pairing.test.ts      (new, TDD)
├── ig-handler.test.ts                    (new, TDD)
└── claude-replier.test.ts                (new, TDD — uses an injected exec stub)

apps/cli/src/
├── commands/
│   ├── ig-reply.ts                       (new)         `personae ig:reply <avatar> <handle> <text>`
│   ├── extension-pair.ts                 (new)         `personae extension:pair` prints/rotates secret
│   └── extension-status.ts               (new)         `personae extension:status` lists connected clients
└── index.ts                              (modified)    register the new commands

packages/persona/src/workspace.ts                       (modified)
   + extensionSecretPath() → ~/.personae/extension_secret
   + igInboundLogPath(name) → already added by Task 8 of old plan; reuse if present, else add

docs/
├── specs/2026-05-13-browser-extension-connector.md     (new) sub-spec
├── plans/context.md                                    (modified) index
└── plans/2026-05-13-phase-6-browser-extension-connector.md (this file)
```

---

## Milestone A — Pairing + WS handshake (Tasks 1–5)

End state: server up, extension loaded unpacked, operator pastes the secret into the popup, popup shows green "Connected". No DM handling yet.

---

### Task 1: Scaffold `@personae/extension-bridge` package

**Files:**

- Create: `packages/extension-bridge/package.json`
- Create: `packages/extension-bridge/tsconfig.json`
- Create: `packages/extension-bridge/context.md`
- Create: `packages/extension-bridge/src/context.md`
- Create: `packages/extension-bridge/src/index.ts`
- Create: `packages/extension-bridge/tests/context.md`

- [ ] **Step 1: package.json**

```json
{
  "name": "@personae/extension-bridge",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": { ".": "./src/index.ts" },
  "dependencies": {
    "zod": "^3.23.0"
  }
}
```

- [ ] **Step 2: tsconfig.json**

```json
{ "extends": "../../tsconfig.base.json", "include": ["src/**/*", "tests/**/*"] }
```

- [ ] **Step 3: context.md (feature folder)**

File: `packages/extension-bridge/context.md`

```markdown
# @personae/extension-bridge

> Wire protocol + auth helpers shared between the local server and the browser extension.

## Purpose

Defines the WebSocket message schema (zod-validated, discriminated union), HMAC auth (sign/verify), and shared-secret persistence helpers. No runtime side effects; pure types + functions. Imported by both `apps/server` and `extension/`.

## Public API

- `WsMessage` (union) + `parseMessage(unknown)` → typed
- `signEnvelope({seq, payload}, secret)` → `Envelope` (the wire format)
- `verifyEnvelope(envelope, secret)` → typed payload or `null`
- `generateSecret()` → 64-char hex string

## Internal flows

HMAC-SHA256 over `JSON.stringify({seq, payload})` keyed by the shared secret. Constant-time compare on verify.

## Contents

- `src/messages.ts` — message schemas + parser
- `src/auth.ts` — sign/verify
- `src/secret.ts` — generation
```

- [ ] **Step 4: stub index.ts**

```ts
// packages/extension-bridge/src/index.ts
// Public exports for @personae/extension-bridge.

export * from "./messages.js";
export * from "./auth.js";
export * from "./secret.js";
```

- [ ] **Step 5: src + tests context.md (minimal templates)**

`packages/extension-bridge/src/context.md`:

```markdown
# src

Implementation of the shared bridge protocol.

## Contents

- `messages.ts` — WS message schema
- `auth.ts` — HMAC envelope sign/verify
- `secret.ts` — shared-secret generation
```

`packages/extension-bridge/tests/context.md`:

```markdown
# tests

Vitest unit tests.

## Contents

- `messages.test.ts` — zod parsing
- `auth.test.ts` — HMAC envelope
```

- [ ] **Step 6: pnpm install + commit**

```bash
pnpm install
git add packages/extension-bridge pnpm-lock.yaml
git commit -m "chore(phase-6): scaffold @personae/extension-bridge"
```

---

### Task 2: Wire-protocol message types (TDD)

**Files:**

- Create: `packages/extension-bridge/src/messages.ts`
- Test: `packages/extension-bridge/tests/messages.test.ts`

The wire is a JSON envelope:

```
{ "seq": <int>, "sig": "<hex>", "payload": <WsMessage> }
```

`WsMessage` is a discriminated union on `type`:

| `type`           | Direction    | Payload fields                                                                                |
| ---------------- | ------------ | --------------------------------------------------------------------------------------------- |
| `hello`          | ext → server | `{client_id, version}`                                                                        |
| `welcome`        | server → ext | `{server_version, paired_avatar}`                                                             |
| `inbound_dm`     | ext → server | `{platform, thread_url, sender_handle, sender_display, text, marker_present, occurred_at_ms}` |
| `outbound_reply` | server → ext | `{platform, thread_url, sender_handle, text, marker}`                                         |
| `send_result`    | ext → server | `{platform, sender_handle, ok, error?}`                                                       |
| `ping` / `pong`  | both ways    | `{}`                                                                                          |

- [ ] **Step 1: Write the failing test**

File: `packages/extension-bridge/tests/messages.test.ts`

```ts
// packages/extension-bridge/tests/messages.test.ts
import { describe, it, expect } from "vitest";
import { parseMessage } from "../src/messages.js";

describe("parseMessage", () => {
  it("parses an inbound_dm message", () => {
    const ok = parseMessage({
      type: "inbound_dm",
      platform: "instagram",
      thread_url: "https://www.instagram.com/direct/t/1234/",
      sender_handle: "janedoe",
      sender_display: "Jane Doe",
      text: "hi maya",
      marker_present: false,
      occurred_at_ms: 1715000000000,
    });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.type).toBe("inbound_dm");
  });

  it("parses outbound_reply", () => {
    const ok = parseMessage({
      type: "outbound_reply",
      platform: "instagram",
      thread_url: "https://www.instagram.com/direct/t/1234/",
      sender_handle: "janedoe",
      text: "hi back",
      marker: "​",
    });
    expect(ok.success).toBe(true);
  });

  it("parses hello / welcome / ping / pong / send_result", () => {
    expect(parseMessage({ type: "hello", client_id: "ext-1", version: "0.0.0" }).success).toBe(true);
    expect(parseMessage({ type: "welcome", server_version: "0.0.0", paired_avatar: "maya" }).success).toBe(
      true,
    );
    expect(parseMessage({ type: "ping" }).success).toBe(true);
    expect(parseMessage({ type: "pong" }).success).toBe(true);
    expect(
      parseMessage({ type: "send_result", platform: "instagram", sender_handle: "j", ok: true }).success,
    ).toBe(true);
  });

  it("rejects unknown type", () => {
    expect(parseMessage({ type: "something_else" }).success).toBe(false);
  });

  it("rejects malformed inbound_dm (missing text)", () => {
    expect(
      parseMessage({
        type: "inbound_dm",
        platform: "instagram",
        thread_url: "x",
        sender_handle: "j",
        sender_display: "J",
        marker_present: false,
        occurred_at_ms: 1,
      }).success,
    ).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

`pnpm --filter @personae/extension-bridge vitest run tests/messages.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

File: `packages/extension-bridge/src/messages.ts`

```ts
// packages/extension-bridge/src/messages.ts
// WS protocol message schemas. Discriminated union on `type`; parsed with zod.

import { z } from "zod";

const Hello = z.object({ type: z.literal("hello"), client_id: z.string(), version: z.string() });
const Welcome = z.object({
  type: z.literal("welcome"),
  server_version: z.string(),
  paired_avatar: z.string(),
});
const Ping = z.object({ type: z.literal("ping") });
const Pong = z.object({ type: z.literal("pong") });
const InboundDM = z.object({
  type: z.literal("inbound_dm"),
  platform: z.enum(["instagram"]),
  thread_url: z.string(),
  sender_handle: z.string(),
  sender_display: z.string(),
  text: z.string(),
  marker_present: z.boolean(),
  occurred_at_ms: z.number(),
});
const OutboundReply = z.object({
  type: z.literal("outbound_reply"),
  platform: z.enum(["instagram"]),
  thread_url: z.string(),
  sender_handle: z.string(),
  text: z.string().min(1).max(2000),
  marker: z.string(),
});
const SendResult = z.object({
  type: z.literal("send_result"),
  platform: z.enum(["instagram"]),
  sender_handle: z.string(),
  ok: z.boolean(),
  error: z.string().optional(),
});

export const WsMessageSchema = z.discriminatedUnion("type", [
  Hello,
  Welcome,
  Ping,
  Pong,
  InboundDM,
  OutboundReply,
  SendResult,
]);

export type WsMessage = z.infer<typeof WsMessageSchema>;
export type InboundDmMsg = z.infer<typeof InboundDM>;
export type OutboundReplyMsg = z.infer<typeof OutboundReply>;
export type SendResultMsg = z.infer<typeof SendResult>;

export function parseMessage(value: unknown): z.SafeParseReturnType<unknown, WsMessage> {
  return WsMessageSchema.safeParse(value);
}
```

- [ ] **Step 4: Run test to verify it passes**

`pnpm --filter @personae/extension-bridge vitest run tests/messages.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/extension-bridge/src/messages.ts packages/extension-bridge/tests/messages.test.ts
git commit -m "feat(phase-6): bridge ws message schemas"
```

---

### Task 3: HMAC envelope + secret helpers (TDD)

**Files:**

- Create: `packages/extension-bridge/src/auth.ts`
- Create: `packages/extension-bridge/src/secret.ts`
- Test: `packages/extension-bridge/tests/auth.test.ts`

- [ ] **Step 1: Write the failing test**

File: `packages/extension-bridge/tests/auth.test.ts`

```ts
// packages/extension-bridge/tests/auth.test.ts
import { describe, it, expect } from "vitest";
import { signEnvelope, verifyEnvelope } from "../src/auth.js";
import { generateSecret } from "../src/secret.js";

describe("signEnvelope / verifyEnvelope", () => {
  const secret = generateSecret();
  const payload = { type: "ping" } as const;

  it("round-trips a valid envelope", () => {
    const env = signEnvelope({ seq: 1, payload }, secret);
    const out = verifyEnvelope(env, secret);
    expect(out).toEqual({ seq: 1, payload });
  });

  it("rejects a tampered payload", () => {
    const env = signEnvelope({ seq: 1, payload }, secret);
    env.payload = { type: "pong" };
    expect(verifyEnvelope(env, secret)).toBeNull();
  });

  it("rejects a tampered seq", () => {
    const env = signEnvelope({ seq: 1, payload }, secret);
    env.seq = 2;
    expect(verifyEnvelope(env, secret)).toBeNull();
  });

  it("rejects wrong secret", () => {
    const env = signEnvelope({ seq: 1, payload }, secret);
    expect(verifyEnvelope(env, generateSecret())).toBeNull();
  });

  it("rejects envelopes missing sig", () => {
    expect(verifyEnvelope({ seq: 1, payload, sig: "" } as never, secret)).toBeNull();
  });
});

describe("generateSecret", () => {
  it("returns a 64-char hex string", () => {
    const s = generateSecret();
    expect(s).toMatch(/^[0-9a-f]{64}$/);
  });

  it("returns different values each call", () => {
    expect(generateSecret()).not.toEqual(generateSecret());
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

`pnpm --filter @personae/extension-bridge vitest run tests/auth.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement secret.ts**

```ts
// packages/extension-bridge/src/secret.ts
// Generates the 32-byte HMAC secret as a 64-char hex string.

import { randomBytes } from "node:crypto";

export function generateSecret(): string {
  return randomBytes(32).toString("hex");
}
```

- [ ] **Step 4: Implement auth.ts**

```ts
// packages/extension-bridge/src/auth.ts
// HMAC-SHA256 envelope sign/verify. Constant-time compare on the hex sig.

import { createHmac, timingSafeEqual } from "node:crypto";
import { parseMessage, type WsMessage } from "./messages.js";

export interface Envelope {
  seq: number;
  sig: string;
  payload: WsMessage;
}

function macOver(seq: number, payload: WsMessage, secret: string): string {
  const canonical = JSON.stringify({ seq, payload });
  return createHmac("sha256", secret).update(canonical).digest("hex");
}

export function signEnvelope(input: { seq: number; payload: WsMessage }, secret: string): Envelope {
  return { seq: input.seq, payload: input.payload, sig: macOver(input.seq, input.payload, secret) };
}

export function verifyEnvelope(env: Envelope, secret: string): { seq: number; payload: WsMessage } | null {
  if (typeof env?.sig !== "string" || env.sig.length === 0) return null;
  const parsed = parseMessage(env.payload);
  if (!parsed.success) return null;
  const expected = macOver(env.seq, parsed.data, secret);
  if (expected.length !== env.sig.length) return null;
  try {
    if (!timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(env.sig, "hex"))) return null;
  } catch {
    return null;
  }
  return { seq: env.seq, payload: parsed.data };
}
```

- [ ] **Step 5: Run test to verify it passes**

`pnpm --filter @personae/extension-bridge vitest run`
Expected: all 7 tests pass.

- [ ] **Step 6: Commit**

```bash
git add packages/extension-bridge/src/auth.ts packages/extension-bridge/src/secret.ts packages/extension-bridge/tests/auth.test.ts
git commit -m "feat(phase-6): hmac envelope sign/verify + secret generator"
```

---

### Task 4: Server-side WS endpoint + pairing route (TDD)

**Files:**

- Modify: `apps/server/package.json` — add `@hono/node-ws`, `@personae/extension-bridge`
- Modify: `packages/persona/src/workspace.ts` — add `extensionSecretPath()`
- Modify: `apps/server/src/config.ts` — add `extension` block to PersonaeConfig
- Create: `apps/server/src/ws/extension-bridge.ts`
- Create: `apps/server/src/ws/outbound-queue.ts`
- Create: `apps/server/src/routes/extension-pairing.ts`
- Create: `apps/server/src/ws/context.md`
- Modify: `apps/server/src/index.ts` — mount WS + pairing
- Tests: `apps/server/tests/ws-extension-bridge.test.ts`, `apps/server/tests/routes-extension-pairing.test.ts`

The bridge maintains a `Map<clientId, ServerWebSocket>` of connected extensions and an `OutboundQueue` of pending `outbound_reply` messages keyed by `(platform, sender_handle)`. When a client connects:

1. Wait for an authenticated `hello` (any other message before that → close 4001).
2. Reply with `welcome { paired_avatar }`.
3. Drain any queued outbounds for this client's paired avatar.

When a queued outbound is enqueued and a matching client is connected → push immediately.

- [ ] **Step 1: Add `extensionSecretPath` to workspace**

File: `packages/persona/src/workspace.ts` — append:

```ts
export function extensionSecretPath(): string {
  return join(workspaceRoot(), "extension_secret");
}
```

Test file: `packages/persona/tests/workspace.test.ts` — add a case:

```ts
import { extensionSecretPath } from "../src/workspace.js";
it("extensionSecretPath under workspace root", () => {
  expect(extensionSecretPath()).toMatch(/extension_secret$/);
});
```

Run: `pnpm --filter @personae/persona vitest run tests/workspace.test.ts`
Expected: PASS.

Commit:

```bash
git add packages/persona/src/workspace.ts packages/persona/tests/workspace.test.ts
git commit -m "feat(phase-6): add extensionSecretPath workspace helper"
```

- [ ] **Step 2: Add deps**

File: `apps/server/package.json` — add to `dependencies`:

```json
"@hono/node-ws": "^1.0.0",
"@personae/extension-bridge": "workspace:*"
```

Run: `pnpm install`

- [ ] **Step 3: Extend PersonaeConfig**

File: `apps/server/src/config.ts` — extend interface + default:

```ts
export interface ExtensionConfig {
  paired_avatar: string;
  auto_reply: boolean;
}

export interface PersonaeConfig {
  schema_version: number;
  api_keys: { elevenlabs: string | null; replicate: string | null };
  preferences: { hil_default: "on" | "off"; backend_port: number };
  claude_code: { verified_at: string | null };
  extension?: ExtensionConfig;
}
```

- [ ] **Step 4: Write the failing pairing-route test**

File: `apps/server/tests/routes-extension-pairing.test.ts`

```ts
// apps/server/tests/routes-extension-pairing.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { mountExtensionPairing } from "../src/routes/extension-pairing.js";
import { extensionSecretPath } from "@personae/persona";

beforeEach(() => {
  const home = mkdtempSync(join(tmpdir(), "pn-"));
  process.env.PERSONAE_HOME = home;
  return () => rmSync(home, { recursive: true, force: true });
});

describe("GET /extension/secret", () => {
  it("creates a secret on first call and returns the same value on second call", async () => {
    const app = new Hono();
    mountExtensionPairing(app);
    const r1 = await app.request("/extension/secret");
    expect(r1.status).toBe(200);
    const { secret: s1 } = (await r1.json()) as { secret: string };
    expect(s1).toMatch(/^[0-9a-f]{64}$/);
    expect(existsSync(extensionSecretPath())).toBe(true);
    expect(readFileSync(extensionSecretPath(), "utf8").trim()).toBe(s1);

    const r2 = await app.request("/extension/secret");
    const { secret: s2 } = (await r2.json()) as { secret: string };
    expect(s2).toBe(s1);
  });
});

describe("POST /extension/rotate", () => {
  it("replaces the existing secret", async () => {
    const app = new Hono();
    mountExtensionPairing(app);
    const before = (await (await app.request("/extension/secret")).json()) as { secret: string };
    const r = await app.request("/extension/rotate", { method: "POST" });
    expect(r.status).toBe(200);
    const after = (await r.json()) as { secret: string };
    expect(after.secret).not.toEqual(before.secret);
  });
});
```

Run: `pnpm --filter @personae/server vitest run tests/routes-extension-pairing.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 5: Implement pairing route**

File: `apps/server/src/routes/extension-pairing.ts`

```ts
// apps/server/src/routes/extension-pairing.ts
// GET /extension/secret returns (and lazily creates) the shared HMAC secret. POST /extension/rotate replaces it.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import type { Hono } from "hono";
import { extensionSecretPath, workspaceRoot } from "@personae/persona";
import { generateSecret } from "@personae/extension-bridge";

async function readOrCreateSecret(): Promise<string> {
  await mkdir(workspaceRoot(), { recursive: true });
  const path = extensionSecretPath();
  if (existsSync(path)) return (await readFile(path, "utf8")).trim();
  const s = generateSecret();
  await writeFile(path, s + "\n", { mode: 0o600 });
  return s;
}

async function rotateSecret(): Promise<string> {
  const path = extensionSecretPath();
  await mkdir(dirname(path), { recursive: true });
  const s = generateSecret();
  await writeFile(path, s + "\n", { mode: 0o600 });
  return s;
}

export function mountExtensionPairing(app: Hono): void {
  app.get("/extension/secret", async (c) => c.json({ secret: await readOrCreateSecret() }));
  app.post("/extension/rotate", async (c) => c.json({ secret: await rotateSecret() }));
}
```

Run: `pnpm --filter @personae/server vitest run tests/routes-extension-pairing.test.ts`
Expected: PASS, 2 tests.

- [ ] **Step 6: Write the failing outbound-queue test**

File: `apps/server/tests/outbound-queue.test.ts`

```ts
// apps/server/tests/outbound-queue.test.ts
import { describe, it, expect } from "vitest";
import { OutboundQueue } from "../src/ws/outbound-queue.js";

const msg = (handle: string, text: string) => ({
  type: "outbound_reply" as const,
  platform: "instagram" as const,
  thread_url: "https://x",
  sender_handle: handle,
  text,
  marker: "​",
});

describe("OutboundQueue", () => {
  it("enqueues per-avatar and drains in FIFO order", () => {
    const q = new OutboundQueue();
    q.enqueue("maya", msg("a", "1"));
    q.enqueue("maya", msg("b", "2"));
    expect(q.drain("maya").map((m) => m.text)).toEqual(["1", "2"]);
    expect(q.drain("maya")).toEqual([]);
  });

  it("isolates per-avatar", () => {
    const q = new OutboundQueue();
    q.enqueue("maya", msg("a", "1"));
    q.enqueue("ramon", msg("a", "2"));
    expect(q.drain("ramon").map((m) => m.text)).toEqual(["2"]);
    expect(q.drain("maya").map((m) => m.text)).toEqual(["1"]);
  });
});
```

Run: `pnpm --filter @personae/server vitest run tests/outbound-queue.test.ts`
Expected: FAIL.

- [ ] **Step 7: Implement outbound-queue**

File: `apps/server/src/ws/outbound-queue.ts`

```ts
// apps/server/src/ws/outbound-queue.ts
// Per-avatar FIFO of pending outbound_reply messages awaiting a connected extension.

import type { OutboundReplyMsg } from "@personae/extension-bridge";

export class OutboundQueue {
  private readonly q: Map<string, OutboundReplyMsg[]> = new Map();

  enqueue(avatar: string, msg: OutboundReplyMsg): void {
    const list = this.q.get(avatar) ?? [];
    list.push(msg);
    this.q.set(avatar, list);
  }

  drain(avatar: string): OutboundReplyMsg[] {
    const list = this.q.get(avatar) ?? [];
    this.q.set(avatar, []);
    return list;
  }

  size(avatar: string): number {
    return (this.q.get(avatar) ?? []).length;
  }
}
```

Run: `pnpm --filter @personae/server vitest run tests/outbound-queue.test.ts`
Expected: PASS, 2 tests.

- [ ] **Step 8: Write the failing WS bridge test**

File: `apps/server/tests/ws-extension-bridge.test.ts`

```ts
// apps/server/tests/ws-extension-bridge.test.ts
// Drives the WS bridge in-process with a fake socket — no real TCP needed.

import { describe, it, expect, beforeEach } from "vitest";
import { ExtensionBridge } from "../src/ws/extension-bridge.js";
import { OutboundQueue } from "../src/ws/outbound-queue.js";
import { signEnvelope, generateSecret, type WsMessage } from "@personae/extension-bridge";

class FakeSocket {
  sent: string[] = [];
  closeCode: number | null = null;
  closeReason: string | null = null;
  send(s: string) {
    this.sent.push(s);
  }
  close(code: number, reason: string) {
    this.closeCode = code;
    this.closeReason = reason;
  }
  readyState = 1; // OPEN
}

const SECRET = generateSecret();

function envelope(seq: number, payload: WsMessage) {
  return signEnvelope({ seq, payload }, SECRET);
}

let bridge: ExtensionBridge;
let queue: OutboundQueue;

beforeEach(() => {
  queue = new OutboundQueue();
  bridge = new ExtensionBridge({ secret: SECRET, pairedAvatar: "maya", queue, onInbound: () => {} });
});

describe("ExtensionBridge", () => {
  it("welcomes after a valid hello", () => {
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    bridge.onMessage(
      sock as never,
      JSON.stringify(envelope(1, { type: "hello", client_id: "ext-1", version: "0.0.0" })),
    );
    expect(sock.sent).toHaveLength(1);
    const parsed = JSON.parse(sock.sent[0]);
    expect(parsed.payload.type).toBe("welcome");
    expect(parsed.payload.paired_avatar).toBe("maya");
  });

  it("closes 4001 on invalid signature", () => {
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    const bad = envelope(1, { type: "hello", client_id: "x", version: "0.0.0" });
    bad.sig = bad.sig.replace(/^./, "0");
    bridge.onMessage(sock as never, JSON.stringify(bad));
    expect(sock.closeCode).toBe(4001);
  });

  it("forwards inbound_dm to onInbound", () => {
    const got: unknown[] = [];
    bridge = new ExtensionBridge({
      secret: SECRET,
      pairedAvatar: "maya",
      queue,
      onInbound: (m) => got.push(m),
    });
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    bridge.onMessage(
      sock as never,
      JSON.stringify(envelope(1, { type: "hello", client_id: "x", version: "0.0.0" })),
    );
    bridge.onMessage(
      sock as never,
      JSON.stringify(
        envelope(2, {
          type: "inbound_dm",
          platform: "instagram",
          thread_url: "u",
          sender_handle: "j",
          sender_display: "J",
          text: "hi",
          marker_present: false,
          occurred_at_ms: 1,
        }),
      ),
    );
    expect(got).toHaveLength(1);
  });

  it("drains queued outbounds on welcome", () => {
    queue.enqueue("maya", {
      type: "outbound_reply",
      platform: "instagram",
      thread_url: "u",
      sender_handle: "j",
      text: "queued",
      marker: "​",
    });
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    bridge.onMessage(
      sock as never,
      JSON.stringify(envelope(1, { type: "hello", client_id: "x", version: "0.0.0" })),
    );
    expect(sock.sent.length).toBe(2); // welcome + 1 outbound
    const outbound = JSON.parse(sock.sent[1]);
    expect(outbound.payload.type).toBe("outbound_reply");
    expect(outbound.payload.text).toBe("queued");
  });

  it("pushes a freshly enqueued outbound to a connected client", () => {
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    bridge.onMessage(
      sock as never,
      JSON.stringify(envelope(1, { type: "hello", client_id: "x", version: "0.0.0" })),
    );
    sock.sent.length = 0;
    bridge.pushOutbound({
      type: "outbound_reply",
      platform: "instagram",
      thread_url: "u",
      sender_handle: "j",
      text: "fresh",
      marker: "​",
    });
    expect(sock.sent).toHaveLength(1);
    expect(JSON.parse(sock.sent[0]).payload.text).toBe("fresh");
  });
});
```

Run: `pnpm --filter @personae/server vitest run tests/ws-extension-bridge.test.ts`
Expected: FAIL.

- [ ] **Step 9: Implement ExtensionBridge**

File: `apps/server/src/ws/extension-bridge.ts`

```ts
// apps/server/src/ws/extension-bridge.ts
// Manages a single connected extension. Authenticates via HMAC envelope; routes inbound DMs to a callback;
// drains pending outbounds on welcome and pushes new outbounds while connected.

import {
  signEnvelope,
  verifyEnvelope,
  type Envelope,
  type WsMessage,
  type InboundDmMsg,
  type OutboundReplyMsg,
} from "@personae/extension-bridge";
import type { OutboundQueue } from "./outbound-queue.js";

interface SocketLike {
  send(s: string): void;
  close(code: number, reason: string): void;
  readyState: number;
}

export interface ExtensionBridgeOpts {
  secret: string;
  pairedAvatar: string;
  queue: OutboundQueue;
  onInbound: (m: InboundDmMsg) => void;
}

const SERVER_VERSION = "0.0.0";

export class ExtensionBridge {
  private socket: SocketLike | null = null;
  private seq = 0;
  private helloed = false;

  constructor(private readonly opts: ExtensionBridgeOpts) {}

  onOpen(sock: SocketLike): void {
    if (this.socket) this.socket.close(4002, "replaced by new connection");
    this.socket = sock;
    this.helloed = false;
  }

  onClose(): void {
    this.socket = null;
    this.helloed = false;
  }

  onMessage(sock: SocketLike, raw: string): void {
    let env: Envelope;
    try {
      env = JSON.parse(raw) as Envelope;
    } catch {
      sock.close(4001, "bad json");
      return;
    }
    const verified = verifyEnvelope(env, this.opts.secret);
    if (!verified) {
      sock.close(4001, "bad signature");
      return;
    }
    const msg = verified.payload;
    if (!this.helloed && msg.type !== "hello") {
      sock.close(4001, "hello required");
      return;
    }
    switch (msg.type) {
      case "hello":
        this.helloed = true;
        this.sendTyped({
          type: "welcome",
          server_version: SERVER_VERSION,
          paired_avatar: this.opts.pairedAvatar,
        });
        for (const queued of this.opts.queue.drain(this.opts.pairedAvatar)) this.sendTyped(queued);
        return;
      case "ping":
        this.sendTyped({ type: "pong" });
        return;
      case "pong":
        return;
      case "inbound_dm":
        this.opts.onInbound(msg);
        return;
      case "send_result":
        return; // ack is informational; persistence already happened
      case "welcome":
      case "outbound_reply":
        return; // server-to-client only — ignore reflected
    }
  }

  pushOutbound(msg: OutboundReplyMsg): void {
    if (this.socket && this.helloed) {
      this.sendTyped(msg);
    } else {
      this.opts.queue.enqueue(this.opts.pairedAvatar, msg);
    }
  }

  private sendTyped(payload: WsMessage): void {
    if (!this.socket) return;
    const env = signEnvelope({ seq: ++this.seq, payload }, this.opts.secret);
    this.socket.send(JSON.stringify(env));
  }
}
```

Run: `pnpm --filter @personae/server vitest run tests/ws-extension-bridge.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 10: Wire WS + pairing into index.ts**

File: `apps/server/src/index.ts`

Add imports at top:

```ts
import { createNodeWebSocket } from "@hono/node-ws";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { ExtensionBridge } from "./ws/extension-bridge.js";
import { OutboundQueue } from "./ws/outbound-queue.js";
import { mountExtensionPairing } from "./routes/extension-pairing.js";
import { extensionSecretPath } from "@personae/persona";
```

Inside `main()`, after `const app = new Hono();`:

```ts
mountExtensionPairing(app);

const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });
const outboundQueue = new OutboundQueue();

const paired = cfg.extension?.paired_avatar;
let bridge: ExtensionBridge | null = null;
if (paired && existsSync(extensionSecretPath())) {
  const secret = (await readFile(extensionSecretPath(), "utf8")).trim();
  bridge = new ExtensionBridge({
    secret,
    pairedAvatar: paired,
    queue: outboundQueue,
    onInbound: () => {}, // Task 7 wires this up
  });

  app.get(
    "/ws/extension",
    upgradeWebSocket(() => ({
      onOpen: (_evt, ws) => bridge!.onOpen(ws as never),
      onClose: () => bridge!.onClose(),
      onMessage: (evt, ws) => bridge!.onMessage(ws as never, typeof evt.data === "string" ? evt.data : ""),
    })),
  );
  info("ws.extension.mounted", { avatar: paired });
} else {
  info("ws.extension.skipped", { reason: "extension config not set" });
}
```

And replace the `serve(...)` call to wire injectWebSocket:

```ts
const server = serve({ fetch: app.fetch, port }, () =>
  info("listening", { port, url: `http://localhost:${port}` }),
);
injectWebSocket(server);
```

- [ ] **Step 11: Run full server test suite**

`pnpm --filter @personae/server vitest run`
Expected: all green.

- [ ] **Step 12: Commit**

```bash
git add apps/server packages/persona/src/workspace.ts pnpm-lock.yaml
git commit -m "feat(phase-6): ws extension bridge + pairing route"
```

---

### Task 5: Scaffold extension + popup + WS client (manual verify, no TDD on Chrome runtime)

**Files:**

- Create everything under `extension/` as listed in the file-structure block
- Manual smoke at end

The extension build uses `@crxjs/vite-plugin` because it handles MV3 service-worker bundling and HMR. The unit tests for parsing/observation logic run under jsdom in `vitest`; the actual extension load is a manual operator step.

- [ ] **Step 1: package.json**

File: `extension/package.json`

```json
{
  "name": "@personae/extension",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "test": "vitest run"
  },
  "dependencies": {
    "@personae/extension-bridge": "workspace:*",
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  },
  "devDependencies": {
    "@crxjs/vite-plugin": "^2.0.0-beta.25",
    "@types/chrome": "^0.0.270",
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "@vitejs/plugin-react": "^4.3.0",
    "jsdom": "^25.0.0",
    "vite": "^5.4.0",
    "vitest": "^2.1.0"
  }
}
```

- [ ] **Step 2: tsconfig.json**

```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": {
    "lib": ["DOM", "DOM.Iterable", "ES2022"],
    "jsx": "react-jsx",
    "types": ["chrome", "vite/client"]
  },
  "include": ["src/**/*", "tests/**/*"]
}
```

- [ ] **Step 3: vite.config.ts**

```ts
// extension/vite.config.ts
// Vite + @crxjs build for MV3 extension. Reads manifest.json as the source of truth.

import { crx } from "@crxjs/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import manifest from "./manifest.json" with { type: "json" };

export default defineConfig({
  plugins: [react(), crx({ manifest })],
  test: { environment: "jsdom" },
});
```

- [ ] **Step 4: manifest.json (MV3)**

```json
{
  "manifest_version": 3,
  "name": "Personae Bridge",
  "version": "0.0.1",
  "description": "Bridges Instagram DMs to the local personae server.",
  "permissions": ["storage", "tabs", "scripting"],
  "host_permissions": ["https://www.instagram.com/*", "http://127.0.0.1:7878/*"],
  "background": { "service_worker": "src/background/index.ts", "type": "module" },
  "content_scripts": [
    {
      "matches": ["https://www.instagram.com/direct/*"],
      "js": ["src/content/instagram.ts"],
      "run_at": "document_idle"
    }
  ],
  "action": { "default_popup": "src/popup/index.html", "default_title": "Personae" },
  "icons": { "16": "icons/16.png", "48": "icons/48.png", "128": "icons/128.png" }
}
```

- [ ] **Step 5: shared/storage.ts**

```ts
// extension/src/shared/storage.ts
// Type-safe wrapper around chrome.storage.local for the small handful of values we persist.

const KEYS = { secret: "secret", paired: "paired" } as const;

export async function getSecret(): Promise<string | null> {
  const { [KEYS.secret]: s } = await chrome.storage.local.get(KEYS.secret);
  return typeof s === "string" && s.length > 0 ? s : null;
}

export async function setSecret(secret: string): Promise<void> {
  await chrome.storage.local.set({ [KEYS.secret]: secret });
}

export async function clearSecret(): Promise<void> {
  await chrome.storage.local.remove(KEYS.secret);
}
```

- [ ] **Step 6: background/ws-client.ts**

```ts
// extension/src/background/ws-client.ts
// Service-worker WebSocket client with exponential-backoff reconnect.

import { signEnvelope, verifyEnvelope, type WsMessage } from "@personae/extension-bridge";

const URL = "ws://127.0.0.1:7878/ws/extension";
const MAX_BACKOFF_MS = 30_000;

export type ConnState = "disconnected" | "connecting" | "connected" | "auth_failed";

export class WsClient {
  private ws: WebSocket | null = null;
  private backoff = 500;
  private seq = 0;
  private state: ConnState = "disconnected";
  private readonly listeners = new Set<(msg: WsMessage) => void>();
  private readonly stateListeners = new Set<(s: ConnState) => void>();

  constructor(private secret: string) {}

  start(): void {
    this.connect();
  }

  setSecret(secret: string): void {
    this.secret = secret;
    if (this.ws) this.ws.close();
  }

  onMessage(fn: (m: WsMessage) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onState(fn: (s: ConnState) => void): () => void {
    this.stateListeners.add(fn);
    fn(this.state);
    return () => this.stateListeners.delete(fn);
  }

  send(payload: WsMessage): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const env = signEnvelope({ seq: ++this.seq, payload }, this.secret);
    this.ws.send(JSON.stringify(env));
  }

  private setState(s: ConnState): void {
    this.state = s;
    for (const l of this.stateListeners) l(s);
  }

  private connect(): void {
    this.setState("connecting");
    const ws = new WebSocket(URL);
    this.ws = ws;
    ws.onopen = () => {
      this.setState("connected");
      this.backoff = 500;
      this.send({ type: "hello", client_id: "extension", version: "0.0.1" });
    };
    ws.onmessage = (evt) => {
      try {
        const env = JSON.parse(typeof evt.data === "string" ? evt.data : "");
        const verified = verifyEnvelope(env, this.secret);
        if (!verified) {
          this.setState("auth_failed");
          ws.close();
          return;
        }
        for (const l of this.listeners) l(verified.payload);
      } catch {
        /* ignore */
      }
    };
    ws.onclose = () => {
      this.ws = null;
      if (this.state !== "auth_failed") this.setState("disconnected");
      setTimeout(() => this.connect(), this.backoff);
      this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
    };
    ws.onerror = () => {
      /* close handler will reconnect */
    };
  }
}
```

- [ ] **Step 7: background/index.ts**

```ts
// extension/src/background/index.ts
// Service-worker entry. Owns the WsClient singleton and routes outbound_reply messages to the active IG tab.

import { WsClient, type ConnState } from "./ws-client.js";
import { getSecret } from "../shared/storage.js";
import type { OutboundReplyMsg } from "@personae/extension-bridge";

let client: WsClient | null = null;
let lastState: ConnState = "disconnected";

async function boot(): Promise<void> {
  const secret = await getSecret();
  if (!secret) return; // wait until popup pairs
  client = new WsClient(secret);
  client.onState((s) => {
    lastState = s;
  });
  client.onMessage((msg) => {
    if (msg.type === "outbound_reply") forwardToContentScript(msg);
  });
  client.start();
}

async function forwardToContentScript(msg: OutboundReplyMsg): Promise<void> {
  const tabs = await chrome.tabs.query({ url: "https://www.instagram.com/direct/*" });
  if (tabs.length === 0) return;
  await chrome.tabs.sendMessage(tabs[0].id!, { kind: "outbound_reply", payload: msg });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.kind === "inbound_dm") {
    client?.send(msg.payload);
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.kind === "get_state") {
    sendResponse({ state: lastState });
    return true;
  }
  if (msg?.kind === "rebind_secret") {
    void (async () => {
      const s = await getSecret();
      if (s && client) client.setSecret(s);
      else if (s) {
        client = new WsClient(s);
        client.start();
      }
      sendResponse({ ok: true });
    })();
    return true;
  }
  return false;
});

void boot();
```

- [ ] **Step 8: popup**

File: `extension/src/popup/index.html`

```html
<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Personae</title>
    <link rel="stylesheet" href="./popup.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./popup.tsx"></script>
  </body>
</html>
```

File: `extension/src/popup/popup.css`

```css
body {
  width: 280px;
  font-family: -apple-system, sans-serif;
  margin: 0;
  padding: 12px;
}
.dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 6px;
  vertical-align: middle;
}
.dot.connected {
  background: #2ecc71;
}
.dot.disconnected {
  background: #e74c3c;
}
.dot.connecting {
  background: #f39c12;
}
.dot.auth_failed {
  background: #8e44ad;
}
input {
  width: 100%;
  padding: 8px;
  margin: 8px 0;
  box-sizing: border-box;
  font-family: monospace;
  font-size: 12px;
}
button {
  width: 100%;
  padding: 8px;
  cursor: pointer;
}
.muted {
  color: #666;
  font-size: 12px;
  margin-top: 8px;
}
```

File: `extension/src/popup/popup.tsx`

```tsx
// extension/src/popup/popup.tsx
// Status + pairing UI. Shows live connection state, accepts the shared secret on first install.

import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import { getSecret, setSecret } from "../shared/storage.js";

function Popup() {
  const [state, setStateLocal] = useState<string>("disconnected");
  const [secret, setSecretLocal] = useState<string>("");
  const [stored, setStored] = useState<string | null>(null);

  useEffect(() => {
    getSecret().then(setStored);
    const tick = setInterval(() => {
      chrome.runtime.sendMessage({ kind: "get_state" }, (r) => r && setStateLocal(r.state));
    }, 500);
    return () => clearInterval(tick);
  }, []);

  async function save() {
    if (!/^[0-9a-f]{64}$/.test(secret.trim())) {
      alert("Secret must be 64 hex chars (from `personae extension:pair`)");
      return;
    }
    await setSecret(secret.trim());
    await chrome.runtime.sendMessage({ kind: "rebind_secret" });
    setStored(secret.trim());
    setSecretLocal("");
  }

  return (
    <div>
      <h3 style={{ margin: 0 }}>Personae Bridge</h3>
      <p>
        <span className={`dot ${state}`} />
        {state}
      </p>
      {stored ? (
        <p className="muted">
          Paired. Secret:{" "}
          <code>
            {stored.slice(0, 8)}…{stored.slice(-4)}
          </code>
        </p>
      ) : (
        <p className="muted">
          Not paired. Run <code>personae extension:pair</code> in your terminal, then paste the secret below.
        </p>
      )}
      <input
        value={secret}
        onChange={(e) => setSecretLocal(e.target.value)}
        placeholder="64-char hex secret"
      />
      <button onClick={save}>Pair</button>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Popup />);
```

- [ ] **Step 9: content/instagram.ts stub** (filled in Task 6/8)

```ts
// extension/src/content/instagram.ts
// IG content script entry. Tasks 6 (observer) and 8 (injector) fill in the actual logic.

console.log("[personae] instagram content script loaded");

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg?.kind === "outbound_reply") {
    console.log("[personae] outbound_reply received (no-op until Task 8)", msg.payload);
    sendResponse({ ok: true });
    return true;
  }
  return false;
});
```

- [ ] **Step 10: Add `extension:pair` and `extension:status` CLI commands**

File: `apps/cli/src/commands/extension-pair.ts`

```ts
// apps/cli/src/commands/extension-pair.ts
// CLI: prints the current extension shared secret (or creates one) and the paste-instructions.

import { configPath, extensionSecretPath } from "@personae/persona";
import { readFileSync, existsSync } from "node:fs";

interface RawCfg {
  preferences?: { backend_port?: number };
}

export async function extensionPair(opts: { rotate?: boolean }): Promise<void> {
  const cfg = (existsSync(configPath()) ? JSON.parse(readFileSync(configPath(), "utf8")) : {}) as RawCfg;
  const port = cfg.preferences?.backend_port ?? 7878;
  const endpoint = opts.rotate ? "extension/rotate" : "extension/secret";
  const method = opts.rotate ? "POST" : "GET";
  const res = await fetch(`http://localhost:${port}/${endpoint}`, { method });
  if (!res.ok) {
    console.error("server not reachable on", port);
    process.exit(1);
  }
  const { secret } = (await res.json()) as { secret: string };
  console.log("\nShared secret (paste into the extension popup):\n");
  console.log("  " + secret + "\n");
  console.log("Stored at:", extensionSecretPath());
}
```

File: `apps/cli/src/commands/extension-status.ts`

```ts
// apps/cli/src/commands/extension-status.ts
// CLI: pings the server for extension connection state.

import { configPath } from "@personae/persona";
import { readFileSync, existsSync } from "node:fs";

interface RawCfg {
  preferences?: { backend_port?: number };
}

export async function extensionStatus(): Promise<void> {
  const cfg = (existsSync(configPath()) ? JSON.parse(readFileSync(configPath(), "utf8")) : {}) as RawCfg;
  const port = cfg.preferences?.backend_port ?? 7878;
  const res = await fetch(`http://localhost:${port}/extension/status`).catch(() => null);
  if (!res) {
    console.error("server not reachable");
    process.exit(1);
  }
  console.log(await res.text());
}
```

(The `/extension/status` route is a tiny addition to `routes/extension-pairing.ts`: return JSON with `{ connected: boolean, paired_avatar: string | null }`. Add it now.)

In `extension-pairing.ts` add:

```ts
export function mountExtensionStatus(
  app: Hono,
  getStatus: () => { connected: boolean; paired_avatar: string | null },
): void {
  app.get("/extension/status", (c) => c.json(getStatus()));
}
```

In `apps/server/src/index.ts`, after creating `bridge`:

```ts
import { mountExtensionStatus } from "./routes/extension-pairing.js";
mountExtensionStatus(app, () => ({
  connected: bridge !== null,
  paired_avatar: paired ?? null,
}));
```

(For Milestone A we just report `bridge !== null`; a richer "currently has open socket" check lands when bridge exposes a `isConnected()` method — add that method as a one-liner: `isConnected(): boolean { return this.socket !== null && this.helloed; }` and call it in the status callback.)

File: `apps/cli/src/index.ts` — register:

```ts
program
  .command("extension:pair")
  .option("--rotate", "rotate the secret")
  .action((opts) => extensionPair(opts));
program.command("extension:status").action(() => extensionStatus());
```

- [ ] **Step 11: Add `extension` block to user's config**

The operator must manually add to `~/.personae/config.json`:

```json
"extension": { "paired_avatar": "<avatar-name>", "auto_reply": false }
```

(Task 14's first step does this for the operator.)

- [ ] **Step 12: Build extension**

```bash
cd extension && pnpm build
```

Expected: `extension/dist/` populated with bundled files.

- [ ] **Step 13: Manual smoke — Milestone A demo**

Operator steps:

1. Edit `~/.personae/config.json` to add the `extension` block above.
2. Start server: `pnpm --filter @personae/server dev` → logs `ws.extension.mounted`.
3. Run `node apps/cli/dist/index.js extension:pair` → prints a 64-char hex secret.
4. Open Chrome → `chrome://extensions` → toggle **Developer mode** → click **Load unpacked** → select `extension/dist/`.
5. Click the Personae icon in the toolbar → paste the secret → click **Pair**.
6. Within ~1s the dot turns **green** and the popup says `connected`.
7. Run `node apps/cli/dist/index.js extension:status` → prints `{"connected":true,"paired_avatar":"<name>"}`.

If green: Milestone A is done. If not, the server log + Chrome's extension service-worker console (`chrome://extensions` → click "service worker" link under the personae card) will show the error.

- [ ] **Step 14: Commit**

```bash
git add extension apps/cli apps/server/src/routes/extension-pairing.ts apps/server/src/ws/extension-bridge.ts apps/server/src/index.ts pnpm-lock.yaml
git commit -m "feat(phase-6): milestone A — extension scaffold + ws bridge + pairing"
```

---

## Milestone B — Inbound capture (Tasks 6–7)

End state: real Instagram DM arrives → within ~1s appears in `chat.jsonl`.

---

### Task 6: IG DOM observer (TDD against jsdom fixtures, then live smoke)

**Files:**

- Create: `extension/src/content/selectors.ts`
- Create: `extension/src/content/dom-observer.ts`
- Modify: `extension/src/content/instagram.ts` — wire observer to background
- Tests: `extension/tests/selectors.test.ts`, `extension/tests/dom-observer.test.ts`
- Test fixtures: `extension/tests/__fixtures__/ig-thread-1.html`, `ig-thread-2.html`

IG's DM thread DOM at time of writing this plan: messages are `<div>`s inside a scrollable thread container. Each message has:

- Text content in a child `<div dir="auto">` (the actual visible text)
- A `<time>` or `aria-label="<time>"` sibling we can use for timestamps
- Author distinguishable by message-row alignment (right = self, left = other) — observable via computed style `justify-content` or a class on the parent row

Selectors are anchored on **structural + ARIA**:

- Thread container: nearest ancestor with `role="grid"` or `role="log"`
- Message rows: direct children of the thread container with `role="row"` (or fallback: divs whose `dir="auto"` descendant contains text)
- Self vs other: parent row's `style.justifyContent === "flex-end"` → self
- Sender display: above the thread container, header has `role="heading"` with the username
- Sender handle: parsed from `location.pathname` — `/direct/t/<thread_id>/` — combined with API URL or scraped from header link `href="/<username>/"`

The observer flow:

```
on mount:
  thread_id ← parsePathname()
  sender_handle, sender_display ← readHeader()
  forwardedIds ← new Set<string>()  # message fingerprints already pushed
  observer ← new MutationObserver(handleMutations)
  observer.observe(threadContainer, { childList: true, subtree: true })
  scanInitial()  # walk current rows to seed forwardedIds (don't forward backlog)

handleMutations(muts):
  for each added row:
    fp ← fingerprint(row)  # hash(text + dir + nearest-time)
    if forwardedIds.has(fp): continue
    forwardedIds.add(fp)
    msg ← parse(row)
    if msg.is_self_row: continue          # skip our own typed messages
    if msg.contains_marker(​): continue # skip bot replies (loop prevent)
    chrome.runtime.sendMessage({kind: "inbound_dm", payload: makeWsMsg(msg, sender_handle, ...)})
```

- [ ] **Step 1: Write the failing selectors test**

File: `extension/tests/selectors.test.ts`

```ts
// extension/tests/selectors.test.ts
// Verifies ARIA-anchored helpers find the right elements in a saved IG-thread HTML fixture.

import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  findThreadContainer,
  findMessageRows,
  readSelfRow,
  readMessageText,
} from "../src/content/selectors.js";

function load(name: string) {
  document.documentElement.innerHTML = readFileSync(join(__dirname, "__fixtures__", name), "utf8");
}

beforeEach(() => {
  document.documentElement.innerHTML = "<head></head><body></body>";
});

describe("selectors", () => {
  it("finds the thread container in fixture 1", () => {
    load("ig-thread-1.html");
    expect(findThreadContainer()).not.toBeNull();
  });

  it("finds all message rows in fixture 1", () => {
    load("ig-thread-1.html");
    const rows = findMessageRows(findThreadContainer()!);
    expect(rows.length).toBeGreaterThan(0);
  });

  it("distinguishes self vs other row by justify-content", () => {
    load("ig-thread-1.html");
    const rows = findMessageRows(findThreadContainer()!);
    // fixture is crafted so first row is from the other user, last from self
    expect(readSelfRow(rows[0])).toBe(false);
    expect(readSelfRow(rows[rows.length - 1])).toBe(true);
  });

  it("reads message text from a row", () => {
    load("ig-thread-1.html");
    const rows = findMessageRows(findThreadContainer()!);
    expect(readMessageText(rows[0])).toBeTruthy();
  });
});
```

- [ ] **Step 2: Craft the HTML fixtures**

Operator captures **real** thread HTML once — this is the only manual fixture step.

1. Open <https://www.instagram.com/direct/t/...> (any thread with at least 2 messages — one from you, one from the other person).
2. Right-click the thread area → **Inspect**.
3. In DevTools, find the nearest ancestor with `role="grid"` or `role="log"` of the messages.
4. Right-click that element → **Copy → Copy outerHTML**.
5. Paste into `extension/tests/__fixtures__/ig-thread-1.html`.
6. Wrap with `<body>...</body>` if not already.
7. Repeat once more with a different conversation as `ig-thread-2.html` for robustness.

(If IG's DOM structure changes between fixture capture and runtime, the observer's selectors will need updating — but tests will catch it immediately because the fixture is frozen.)

- [ ] **Step 3: Run test to verify it fails**

`pnpm --filter @personae/extension test selectors`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement selectors.ts**

File: `extension/src/content/selectors.ts`

```ts
// extension/src/content/selectors.ts
// ARIA + structural helpers to locate IG DM elements. All selectors live here so UI changes only need one file updated.

export function findThreadContainer(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>('[role="log"]') ??
    document.querySelector<HTMLElement>('[role="grid"]') ??
    null
  );
}

export function findMessageRows(container: HTMLElement): HTMLElement[] {
  const rows = container.querySelectorAll<HTMLElement>('[role="row"]');
  if (rows.length > 0) return Array.from(rows);
  // fallback: rows are divs with dir="auto" deep inside
  return Array.from(container.querySelectorAll<HTMLElement>('div[dir="auto"]'))
    .map((el) => el.closest<HTMLElement>("div[style*='flex']"))
    .filter((el): el is HTMLElement => el !== null);
}

export function readSelfRow(row: HTMLElement): boolean {
  // self rows align right; computed style is the most resilient signal
  const inline = row.style.justifyContent;
  if (inline === "flex-end") return true;
  if (typeof getComputedStyle === "function") {
    return getComputedStyle(row).justifyContent === "flex-end";
  }
  return false;
}

export function readMessageText(row: HTMLElement): string {
  const node = row.querySelector<HTMLElement>('div[dir="auto"]');
  return (node?.innerText ?? node?.textContent ?? "").trim();
}

export function readSenderHandleFromUrl(): string | null {
  // /direct/t/<thread_id>/ — IG doesn't put the handle here; we read from header instead.
  return null;
}

export function readHeaderHandleAndDisplay(): { handle: string; display: string } | null {
  const header =
    document.querySelector<HTMLElement>('header[role="banner"]') ??
    document.querySelector<HTMLElement>("header");
  if (!header) return null;
  const link = header.querySelector<HTMLAnchorElement>('a[href^="/"]');
  const heading = header.querySelector<HTMLElement>('[role="heading"]') ?? header.querySelector("h1, h2");
  const handle = link?.getAttribute("href")?.replace(/^\/|\/$/g, "") ?? null;
  const display = heading?.innerText?.trim() ?? handle ?? null;
  if (!handle || !display) return null;
  return { handle, display };
}
```

Run: `pnpm --filter @personae/extension test selectors`
Expected: PASS.

- [ ] **Step 5: Write the failing observer test**

File: `extension/tests/dom-observer.test.ts`

```ts
// extension/tests/dom-observer.test.ts
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startObserver } from "../src/content/dom-observer.js";

beforeEach(() => {
  document.documentElement.innerHTML = readFileSync(
    join(__dirname, "__fixtures__", "ig-thread-1.html"),
    "utf8",
  );
});

describe("dom observer", () => {
  it("does not forward backlog rows present on mount", () => {
    const seen: unknown[] = [];
    startObserver({
      onInbound: (m) => seen.push(m),
      header: { handle: "janedoe", display: "Jane Doe" },
      threadUrl: "https://www.instagram.com/direct/t/123/",
      marker: "​",
    });
    expect(seen).toHaveLength(0);
  });

  it("forwards a freshly added other-side row", async () => {
    const seen: unknown[] = [];
    startObserver({
      onInbound: (m) => seen.push(m),
      header: { handle: "janedoe", display: "Jane Doe" },
      threadUrl: "https://www.instagram.com/direct/t/123/",
      marker: "​",
    });
    const container = document.querySelector('[role="log"], [role="grid"]') as HTMLElement;
    const row = document.createElement("div");
    row.setAttribute("role", "row");
    row.style.justifyContent = "flex-start"; // other side
    row.innerHTML = '<div dir="auto">new inbound text</div>';
    container.appendChild(row);
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(1);
    expect((seen[0] as { text: string }).text).toBe("new inbound text");
  });

  it("ignores self rows", async () => {
    const seen: unknown[] = [];
    startObserver({
      onInbound: (m) => seen.push(m),
      header: { handle: "j", display: "J" },
      threadUrl: "x",
      marker: "​",
    });
    const container = document.querySelector('[role="log"], [role="grid"]') as HTMLElement;
    const row = document.createElement("div");
    row.setAttribute("role", "row");
    row.style.justifyContent = "flex-end";
    row.innerHTML = '<div dir="auto">my own message</div>';
    container.appendChild(row);
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(0);
  });

  it("ignores rows containing the loop-prevention marker", async () => {
    const seen: unknown[] = [];
    startObserver({
      onInbound: (m) => seen.push(m),
      header: { handle: "j", display: "J" },
      threadUrl: "x",
      marker: "​",
    });
    const container = document.querySelector('[role="log"], [role="grid"]') as HTMLElement;
    const row = document.createElement("div");
    row.setAttribute("role", "row");
    row.style.justifyContent = "flex-start";
    row.innerHTML = '<div dir="auto">echoed bot reply​</div>';
    container.appendChild(row);
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(0);
  });

  it("deduplicates identical re-renders", async () => {
    const seen: unknown[] = [];
    startObserver({
      onInbound: (m) => seen.push(m),
      header: { handle: "j", display: "J" },
      threadUrl: "x",
      marker: "​",
    });
    const container = document.querySelector('[role="log"], [role="grid"]') as HTMLElement;
    const make = () => {
      const row = document.createElement("div");
      row.setAttribute("role", "row");
      row.style.justifyContent = "flex-start";
      row.innerHTML = '<div dir="auto">same text</div>';
      return row;
    };
    container.appendChild(make());
    await new Promise((r) => setTimeout(r, 50));
    container.appendChild(make());
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(1);
  });
});
```

Run: `pnpm --filter @personae/extension test dom-observer`
Expected: FAIL — module not found.

- [ ] **Step 6: Implement dom-observer.ts**

File: `extension/src/content/dom-observer.ts`

```ts
// extension/src/content/dom-observer.ts
// Watches the IG thread DOM for new inbound messages and forwards them via the supplied callback.

import { findMessageRows, findThreadContainer, readMessageText, readSelfRow } from "./selectors.js";
import type { InboundDmMsg } from "@personae/extension-bridge";

export interface ObserverOpts {
  onInbound: (m: InboundDmMsg) => void;
  header: { handle: string; display: string };
  threadUrl: string;
  marker: string;
}

function fingerprint(row: HTMLElement): string {
  return `${row.style.justifyContent}|${readMessageText(row)}`;
}

export function startObserver(opts: ObserverOpts): () => void {
  const container = findThreadContainer();
  if (!container) return () => {};
  const seen = new Set<string>();
  for (const row of findMessageRows(container)) seen.add(fingerprint(row));

  const handleRow = (row: HTMLElement) => {
    const fp = fingerprint(row);
    if (seen.has(fp)) return;
    seen.add(fp);
    if (readSelfRow(row)) return;
    const text = readMessageText(row);
    if (!text || text.includes(opts.marker)) return;
    opts.onInbound({
      type: "inbound_dm",
      platform: "instagram",
      thread_url: opts.threadUrl,
      sender_handle: opts.header.handle,
      sender_display: opts.header.display,
      text,
      marker_present: false,
      occurred_at_ms: Date.now(),
    });
  };

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        // The added node may BE a row, or contain rows
        if (node.matches('[role="row"]')) handleRow(node);
        for (const r of node.querySelectorAll<HTMLElement>('[role="row"]')) handleRow(r);
      }
    }
  });
  observer.observe(container, { childList: true, subtree: true });
  return () => observer.disconnect();
}
```

Run: `pnpm --filter @personae/extension test`
Expected: all extension tests pass.

- [ ] **Step 7: Wire observer in content/instagram.ts**

File: `extension/src/content/instagram.ts`

```ts
// extension/src/content/instagram.ts
// IG content script. Mounts the DOM observer once the thread is in the DOM and forwards inbound DMs to the service worker.

import { startObserver } from "./dom-observer.js";
import { readHeaderHandleAndDisplay } from "./selectors.js";

const MARKER = "​";

let stop: (() => void) | null = null;

function tryStart(): void {
  if (stop) return;
  const header = readHeaderHandleAndDisplay();
  if (!header) return;
  stop = startObserver({
    header,
    threadUrl: location.href,
    marker: MARKER,
    onInbound: (m) => chrome.runtime.sendMessage({ kind: "inbound_dm", payload: m }),
  });
  console.log("[personae] observer started for", header.handle);
}

// IG is a SPA — the thread mounts after route change. Poll for up to 30s.
const poll = setInterval(() => {
  tryStart();
  if (stop) clearInterval(poll);
}, 500);
setTimeout(() => clearInterval(poll), 30_000);

// Re-bind on URL changes (SPA navigation between threads)
let lastHref = location.href;
new MutationObserver(() => {
  if (location.href !== lastHref) {
    lastHref = location.href;
    stop?.();
    stop = null;
    tryStart();
  }
}).observe(document.body, { childList: true, subtree: true });

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg?.kind === "outbound_reply") {
    console.log("[personae] outbound_reply received (no-op until Task 8)", msg.payload);
    sendResponse({ ok: true });
    return true;
  }
  return false;
});
```

- [ ] **Step 8: Commit**

```bash
git add extension/src/content extension/tests
git commit -m "feat(phase-6): ig dom observer + inbound forwarding"
```

---

### Task 7: Server inbound handler (TDD)

**Files:**

- Create: `apps/server/src/ig-handler.ts`
- Modify: `apps/server/src/index.ts` — wire `onInbound`
- Test: `apps/server/tests/ig-handler.test.ts`

(This is the same shape as Task 9 of the old plan; reuse if that one was implemented, otherwise create fresh.)

- [ ] **Step 1: Write the failing test**

File: `apps/server/tests/ig-handler.test.ts`

```ts
// apps/server/tests/ig-handler.test.ts
// processInboundDM (extension flavour): resolves identity, appends inbound to chat.jsonl.

import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { setIdentityDb, resolveIdentity, readChatTail } from "@personae/persona";
import { processInboundDM } from "../src/ig-handler.js";

beforeEach(() => {
  const home = mkdtempSync(join(tmpdir(), "pn-"));
  process.env.PERSONAE_HOME = home;
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE identity_index (avatar_id TEXT, platform TEXT, handle TEXT, person_id TEXT, PRIMARY KEY (avatar_id, platform, handle));
    CREATE TABLE fan_index (avatar_id TEXT, person_id TEXT, msg_count INTEGER, last_seen TEXT, PRIMARY KEY (avatar_id, person_id));
  `);
  setIdentityDb(db);
  return () => rmSync(home, { recursive: true, force: true });
});

describe("processInboundDM", () => {
  it("creates person and appends to chat.jsonl", async () => {
    await processInboundDM("maya", {
      type: "inbound_dm",
      platform: "instagram",
      thread_url: "https://x",
      sender_handle: "janedoe",
      sender_display: "Jane",
      text: "hi maya",
      marker_present: false,
      occurred_at_ms: 1715000000000,
    });
    const pid = await resolveIdentity("maya", "instagram", "janedoe");
    expect(pid).not.toBeNull();
    const tail = await readChatTail("maya", "instagram", "janedoe", 10);
    expect(tail.map((m) => m.text)).toEqual(["hi maya"]);
    expect(tail[0].dir).toBe("in");
  });

  it("reuses existing person", async () => {
    const dm = (text: string) => ({
      type: "inbound_dm" as const,
      platform: "instagram" as const,
      thread_url: "u",
      sender_handle: "j",
      sender_display: "J",
      text,
      marker_present: false,
      occurred_at_ms: Date.now(),
    });
    await processInboundDM("maya", dm("a"));
    const pid1 = await resolveIdentity("maya", "instagram", "j");
    await processInboundDM("maya", dm("b"));
    const pid2 = await resolveIdentity("maya", "instagram", "j");
    expect(pid1).toEqual(pid2);
  });
});
```

- [ ] **Step 2: Run test, FAIL**

`pnpm --filter @personae/server vitest run tests/ig-handler.test.ts`

- [ ] **Step 3: Implement**

File: `apps/server/src/ig-handler.ts`

```ts
// apps/server/src/ig-handler.ts
// Inbound DM pipeline: identity resolve → person creation if new → append to chat.jsonl.

import type { InboundDmMsg } from "@personae/extension-bridge";
import { appendMessage, createPerson, resolveIdentity } from "@personae/persona";

export async function processInboundDM(avatarName: string, dm: InboundDmMsg): Promise<void> {
  let personId = await resolveIdentity(avatarName, "instagram", dm.sender_handle);
  if (!personId) personId = await createPerson(avatarName, "instagram", dm.sender_handle);
  await appendMessage(avatarName, "instagram", dm.sender_handle, {
    ts: new Date(dm.occurred_at_ms).toISOString(),
    dir: "in",
    text: dm.text,
  });
}
```

Run: `pnpm --filter @personae/server vitest run tests/ig-handler.test.ts`
Expected: PASS.

- [ ] **Step 4: Wire into index.ts**

In `apps/server/src/index.ts` where `bridge` is created, replace the empty `onInbound`:

```ts
import { processInboundDM } from "./ig-handler.js";

bridge = new ExtensionBridge({
  secret,
  pairedAvatar: paired,
  queue: outboundQueue,
  onInbound: (m) => {
    void processInboundDM(paired, m).catch((err) => warn("ig.handler.failed", { err: String(err) }));
  },
});
```

- [ ] **Step 5: Live smoke — Milestone B demo**

1. Server running, extension paired (Milestone A).
2. Open <https://www.instagram.com/direct/inbox/> in Chrome → open any thread.
3. From a different account/device, send a DM to your paired IG account in that thread.
4. Within ~1s, run:
   ```bash
   tail -1 ~/.personae/avatars/<avatar>/platforms/instagram/<sender_handle>/chat.jsonl
   ```
   Expected: a JSON line with `dir:"in"` and the message text.
5. Optional: open the extension service-worker console (`chrome://extensions` → "service worker") — should see `inbound_dm` log.

If the DM doesn't appear: open Chrome DevTools on the IG tab and check the content-script console for `[personae] observer started` and any errors. Most-likely root cause: IG changed the DOM since fixture capture. Update `selectors.ts`, re-capture a fresh fixture, re-run the unit tests, rebuild extension.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/ig-handler.ts apps/server/src/index.ts apps/server/tests/ig-handler.test.ts
git commit -m "feat(phase-6): milestone B — inbound dm storage via extension"
```

---

## Milestone C — Operator-drafted outbound (Tasks 8–9)

End state: `personae ig:reply <avatar> <handle> "hi back"` types the text into the open IG thread and sends it.

---

### Task 8: DOM injector + content-script handler (TDD where possible)

**Files:**

- Create: `extension/src/content/dom-injector.ts`
- Modify: `extension/src/content/instagram.ts` — handle `outbound_reply`
- Test: `extension/tests/dom-injector.test.ts`

The injector flow:

1. Find the composer: `[contenteditable="true"][role="textbox"]` inside the thread footer.
2. Focus it.
3. Insert text via `document.execCommand("insertText", false, text + MARKER)`. This dispatches the right input event for IG's React state to register the text. (Fallback: `InputEvent("insertText", { data: text })` dispatch.)
4. Find the Send button: ancestor `<form>` of the composer, then `button[type="submit"]` or sibling with `role="button"` and aria-label matching `/send/i`.
5. If the button is disabled, wait up to 1500ms polling — IG takes a tick to enable it after text appears.
6. Click it. Confirm by checking that the composer's content empties within 1000ms.
7. Return success/failure to the service worker; service worker forwards `send_result` to server.

- [ ] **Step 1: Write the failing test**

File: `extension/tests/dom-injector.test.ts`

```ts
// extension/tests/dom-injector.test.ts
// Unit-tests the injector against a minimal jsdom fixture that imitates IG's composer + send button.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { injectAndSend } from "../src/content/dom-injector.js";

function mountComposer({ disabled = false } = {}) {
  document.body.innerHTML = `
    <form>
      <div role="textbox" contenteditable="true" id="composer"></div>
      <button type="submit" aria-label="Send" id="send" ${disabled ? "disabled" : ""}>Send</button>
    </form>`;
  const composer = document.getElementById("composer")!;
  const send = document.getElementById("send") as HTMLButtonElement;
  // Simulate IG: when composer has text, enable the button
  composer.addEventListener("input", () => {
    send.disabled = composer.textContent?.trim().length === 0;
  });
  send.addEventListener("click", () => {
    composer.textContent = "";
  });
  return { composer, send };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("injectAndSend", () => {
  it("types text into composer and clicks send", async () => {
    const { composer, send } = mountComposer();
    const clickSpy = vi.spyOn(send, "click");
    const ok = await injectAndSend("hello ​");
    expect(ok).toBe(true);
    expect(clickSpy).toHaveBeenCalled();
    expect(composer.textContent).toBe("");
  });

  it("returns false if no composer is present", async () => {
    document.body.innerHTML = "";
    expect(await injectAndSend("hi")).toBe(false);
  });

  it("waits for the send button to enable", async () => {
    const { composer, send } = mountComposer({ disabled: true });
    // Don't auto-enable on input for this test; do it after 50ms instead
    composer.removeEventListener("input", null as never);
    setTimeout(() => {
      send.disabled = false;
    }, 60);
    send.addEventListener("click", () => {
      composer.textContent = "";
    });
    const ok = await injectAndSend("hi");
    expect(ok).toBe(true);
  });
});
```

- [ ] **Step 2: Run test, FAIL**

`pnpm --filter @personae/extension test dom-injector`

- [ ] **Step 3: Implement**

File: `extension/src/content/dom-injector.ts`

```ts
// extension/src/content/dom-injector.ts
// Types text into IG's composer and clicks Send. Returns true on confirmed send (composer cleared).

function findComposer(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[contenteditable="true"][role="textbox"]');
}

function findSendButton(composer: HTMLElement): HTMLButtonElement | null {
  const form = composer.closest("form");
  const root = form ?? composer.parentElement;
  if (!root) return null;
  return (
    root.querySelector<HTMLButtonElement>('button[type="submit"]') ??
    root.querySelector<HTMLButtonElement>('button[aria-label="Send"]') ??
    (root.querySelector<HTMLButtonElement>('[role="button"][aria-label="Send"]') as HTMLButtonElement)
  );
}

async function waitUntil(pred: () => boolean, timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (pred()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
}

export async function injectAndSend(textWithMarker: string): Promise<boolean> {
  const composer = findComposer();
  if (!composer) return false;
  composer.focus();
  const inserted =
    typeof document.execCommand === "function" && document.execCommand("insertText", false, textWithMarker);
  if (!inserted) {
    composer.textContent = textWithMarker;
    composer.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertText", data: textWithMarker }),
    );
  }
  const send = findSendButton(composer);
  if (!send) return false;
  const enabled = await waitUntil(() => !send.disabled, 1500);
  if (!enabled) return false;
  send.click();
  return waitUntil(() => (composer.textContent ?? "").trim().length === 0, 1500);
}
```

Run: `pnpm --filter @personae/extension test dom-injector`
Expected: PASS.

- [ ] **Step 4: Wire outbound handler in content script**

File: `extension/src/content/instagram.ts` — replace the outbound listener:

```ts
chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  if (msg?.kind === "outbound_reply") {
    void (async () => {
      const ok = await injectAndSend(msg.payload.text + msg.payload.marker);
      sendResponse({ ok });
    })();
    return true;
  }
  return false;
});
```

Add `import { injectAndSend } from "./dom-injector.js";` at the top.

- [ ] **Step 5: Background relays send_result back to server**

File: `extension/src/background/index.ts` — update `forwardToContentScript`:

```ts
async function forwardToContentScript(msg: OutboundReplyMsg): Promise<void> {
  const tabs = await chrome.tabs.query({ url: "https://www.instagram.com/direct/*" });
  if (tabs.length === 0 || !tabs[0].id) {
    client?.send({
      type: "send_result",
      platform: "instagram",
      sender_handle: msg.sender_handle,
      ok: false,
      error: "no IG tab open",
    });
    return;
  }
  try {
    const resp = (await chrome.tabs.sendMessage(tabs[0].id, { kind: "outbound_reply", payload: msg })) as {
      ok?: boolean;
    };
    client?.send({
      type: "send_result",
      platform: "instagram",
      sender_handle: msg.sender_handle,
      ok: resp?.ok === true,
    });
  } catch (err) {
    client?.send({
      type: "send_result",
      platform: "instagram",
      sender_handle: msg.sender_handle,
      ok: false,
      error: String(err),
    });
  }
}
```

- [ ] **Step 6: Commit**

```bash
git add extension/src/content/dom-injector.ts extension/src/content/instagram.ts extension/src/background/index.ts extension/tests/dom-injector.test.ts
git commit -m "feat(phase-6): dom injector + outbound reply handling"
```

---

### Task 9: `personae ig:reply` CLI + send route (TDD)

**Files:**

- Create: `apps/server/src/routes/instagram-send.ts`
- Modify: `apps/server/src/index.ts` — mount send route
- Create: `apps/cli/src/commands/ig-reply.ts`
- Modify: `apps/cli/src/index.ts`
- Test: `apps/server/tests/routes-instagram-send.test.ts`

Send-route logic:

1. Validate body `{ handle, text }`.
2. Build an `OutboundReplyMsg` with the loop-prevention marker appended.
3. Append outbound to chat.jsonl immediately (`dir: "out"`) — so the file reflects the operator's intent even if the extension is offline.
4. Call `bridge.pushOutbound(...)`. If bridge is null or not connected, the message is enqueued and will drain on next connect.
5. Return `{ queued: !connected, marker: "​" }`.

- [ ] **Step 1: Write the failing test**

File: `apps/server/tests/routes-instagram-send.test.ts`

```ts
// apps/server/tests/routes-instagram-send.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Hono } from "hono";
import { setIdentityDb, readChatTail } from "@personae/persona";
import { mountInstagramSend } from "../src/routes/instagram-send.js";

interface PushSpy {
  calls: unknown[];
  push(m: unknown): void;
}
function makeBridge(): PushSpy {
  return {
    calls: [],
    push(m) {
      this.calls.push(m);
    },
  };
}

beforeEach(() => {
  const home = mkdtempSync(join(tmpdir(), "pn-"));
  process.env.PERSONAE_HOME = home;
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE identity_index (avatar_id TEXT, platform TEXT, handle TEXT, person_id TEXT, PRIMARY KEY (avatar_id, platform, handle));
    CREATE TABLE fan_index (avatar_id TEXT, person_id TEXT, msg_count INTEGER, last_seen TEXT, PRIMARY KEY (avatar_id, person_id));
  `);
  setIdentityDb(db);
  return () => rmSync(home, { recursive: true, force: true });
});

describe("POST /avatars/:name/instagram/send", () => {
  it("appends outbound to chat.jsonl and forwards to bridge.pushOutbound", async () => {
    const bridge = makeBridge();
    const app = new Hono();
    mountInstagramSend(app, { pushOutbound: (m) => bridge.push(m) });
    const res = await app.request("/avatars/maya/instagram/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle: "janedoe", text: "hi back" }),
    });
    expect(res.status).toBe(200);
    const tail = await readChatTail("maya", "instagram", "janedoe", 10);
    expect(tail[0].text).toBe("hi back");
    expect(tail[0].dir).toBe("out");
    expect(bridge.calls).toHaveLength(1);
    expect((bridge.calls[0] as { text: string; marker: string }).marker).toBe("​");
  });

  it("rejects invalid body", async () => {
    const app = new Hono();
    mountInstagramSend(app, { pushOutbound: () => {} });
    const res = await app.request("/avatars/maya/instagram/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle: "" }),
    });
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Implement**

File: `apps/server/src/routes/instagram-send.ts`

```ts
// apps/server/src/routes/instagram-send.ts
// Operator-triggered outbound DM. Persists to chat.jsonl, hands off to the extension bridge.

import type { Hono } from "hono";
import { z } from "zod";
import { appendMessage } from "@personae/persona";
import type { OutboundReplyMsg } from "@personae/extension-bridge";

const Body = z.object({ handle: z.string().min(1), text: z.string().min(1).max(2000) });

const MARKER = "​";

export interface SendDeps {
  pushOutbound: (m: OutboundReplyMsg) => void;
}

export function mountInstagramSend(app: Hono, deps: SendDeps): void {
  app.post("/avatars/:name/instagram/send", async (c) => {
    const name = c.req.param("name");
    const v = Body.safeParse(await c.req.json().catch(() => null));
    if (!v.success) return c.json({ error: v.error.flatten() }, 400);
    await appendMessage(name, "instagram", v.data.handle, {
      ts: new Date().toISOString(),
      dir: "out",
      text: v.data.text,
    });
    deps.pushOutbound({
      type: "outbound_reply",
      platform: "instagram",
      thread_url: "",
      sender_handle: v.data.handle,
      text: v.data.text,
      marker: MARKER,
    });
    return c.json({ ok: true, marker: MARKER });
  });
}
```

Run: `pnpm --filter @personae/server vitest run tests/routes-instagram-send.test.ts`
Expected: PASS.

- [ ] **Step 3: Wire send route in index.ts**

```ts
import { mountInstagramSend } from "./routes/instagram-send.js";
mountInstagramSend(app, {
  pushOutbound: (m) => bridge?.pushOutbound(m) ?? outboundQueue.enqueue(paired ?? "", m),
});
```

- [ ] **Step 4: Implement CLI command**

File: `apps/cli/src/commands/ig-reply.ts`

```ts
// apps/cli/src/commands/ig-reply.ts
// `personae ig:reply <avatar> <handle> <text>` — POST to local send endpoint.

import { configPath } from "@personae/persona";
import { readFileSync, existsSync } from "node:fs";

interface RawCfg {
  preferences?: { backend_port?: number };
}

function port(): number {
  if (!existsSync(configPath())) return 7878;
  return (JSON.parse(readFileSync(configPath(), "utf8")) as RawCfg).preferences?.backend_port ?? 7878;
}

export async function igReply(avatar: string, handle: string, text: string): Promise<void> {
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
  console.log("queued/sent.", body);
}
```

File: `apps/cli/src/index.ts` — register:

```ts
import { igReply } from "./commands/ig-reply.js";
program
  .command("ig:reply <avatar> <handle> <text>")
  .description("Send a reply through the extension")
  .action((a: string, h: string, t: string) => igReply(a, h, t));
```

- [ ] **Step 5: Live smoke — Milestone C demo**

1. Server + extension running, IG thread open in Chrome.
2. From your other account, DM the bot. (Re-verify Milestone B: line appears in chat.jsonl.)
3. Run: `node apps/cli/dist/index.js ig:reply <avatar> <other_account_handle> "got it"`.
4. Watch the IG tab — within ~1s the composer fills with `got it`, the Send button clicks, the message appears in the thread, and the other phone receives the DM.
5. Verify chat.jsonl now has both lines.

If the composer text appears but Send doesn't click: Inspect the form footer in DevTools and tune `findSendButton` in `dom-injector.ts`. Common fix: button isn't `type="submit"` but a div with `role="button"` — already handled in the selector, but `aria-label` may be localized; if your IG UI is in another language, change the `/send/i` filter to include the local word.

If the composer doesn't receive text: IG may use a Lexical/Draft.js editor that ignores `execCommand`. Fallback path is already implemented; if neither works, switch to a `ClipboardEvent("paste")` simulation:

```ts
const dt = new DataTransfer();
dt.setData("text/plain", textWithMarker);
composer.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true }));
```

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/routes/instagram-send.ts apps/server/src/index.ts apps/server/tests/routes-instagram-send.test.ts apps/cli/src/commands/ig-reply.ts apps/cli/src/index.ts
git commit -m "feat(phase-6): milestone C — operator-drafted outbound replies"
```

---

## Milestone D — Auto-reply via Claude CLI (Tasks 10–11)

End state: when an inbound DM arrives and `extension.auto_reply: true` for that avatar, the server invokes `claude -p` with the avatar's persona/voice context and the recent chat tail, captures the reply text, and pushes it through the bridge — all within a few seconds.

---

### Task 10: `claude-replier.ts` (TDD with injected exec)

**Files:**

- Create: `apps/server/src/claude-replier.ts`
- Test: `apps/server/tests/claude-replier.test.ts`

The replier builds a single-prompt input for `claude -p` consisting of:

- The avatar's `persona.md` and `voice.md` (read from `@personae/persona`)
- The last N (=20) lines of the relevant `chat.jsonl`
- A trailing instruction: "Reply in <handle's> chat, in <avatar>'s voice, ≤ 2 short messages. Output only the reply text, no preamble."

It then `spawn`s `claude -p "<prompt>"`, captures stdout, trims, returns. If stdout is empty or the process exits non-zero, throws.

The test injects a fake `exec` so we never spawn a real Claude.

- [ ] **Step 1: Write the failing test**

File: `apps/server/tests/claude-replier.test.ts`

```ts
// apps/server/tests/claude-replier.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { setIdentityDb, appendMessage, createPerson } from "@personae/persona";
import { generateReply, type ExecFn } from "../src/claude-replier.js";

let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "pn-"));
  process.env.PERSONAE_HOME = home;
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE identity_index (avatar_id TEXT, platform TEXT, handle TEXT, person_id TEXT, PRIMARY KEY (avatar_id, platform, handle));
    CREATE TABLE fan_index (avatar_id TEXT, person_id TEXT, msg_count INTEGER, last_seen TEXT, PRIMARY KEY (avatar_id, person_id));
  `);
  setIdentityDb(db);
  mkdirSync(join(home, "avatars", "maya"), { recursive: true });
  writeFileSync(join(home, "avatars", "maya", "persona.md"), "# Maya\nVoice: warm, brief.");
  writeFileSync(
    join(home, "avatars", "maya", "voice.md"),
    "- Never use emojis.\n- One short sentence preferred.",
  );
  return () => rmSync(home, { recursive: true, force: true });
});

describe("generateReply", () => {
  it("composes a prompt from persona + voice + chat tail and returns stdout trimmed", async () => {
    await createPerson("maya", "instagram", "j");
    await appendMessage("maya", "instagram", "j", {
      ts: "2026-05-13T00:00:00Z",
      dir: "in",
      text: "what's up?",
    });

    const seen: string[] = [];
    const fakeExec: ExecFn = async (cmd, args, input) => {
      seen.push(args.join(" "));
      seen.push(input);
      return { code: 0, stdout: "  not much, you?\n", stderr: "" };
    };
    const reply = await generateReply("maya", "j", { exec: fakeExec });
    expect(reply).toBe("not much, you?");
    expect(seen[0]).toMatch(/-p/);
    expect(seen[1]).toMatch(/persona/i);
    expect(seen[1]).toMatch(/what's up\?/);
    expect(seen[1]).toMatch(/voice/i);
  });

  it("throws on non-zero exit", async () => {
    await createPerson("maya", "instagram", "j");
    await appendMessage("maya", "instagram", "j", { ts: "2026-05-13T00:00:00Z", dir: "in", text: "hi" });
    const fakeExec: ExecFn = async () => ({ code: 1, stdout: "", stderr: "bad" });
    await expect(generateReply("maya", "j", { exec: fakeExec })).rejects.toThrow(/claude exit 1/);
  });

  it("throws on empty stdout", async () => {
    await createPerson("maya", "instagram", "j");
    await appendMessage("maya", "instagram", "j", { ts: "2026-05-13T00:00:00Z", dir: "in", text: "hi" });
    const fakeExec: ExecFn = async () => ({ code: 0, stdout: "  \n", stderr: "" });
    await expect(generateReply("maya", "j", { exec: fakeExec })).rejects.toThrow(/empty reply/);
  });
});
```

- [ ] **Step 2: Implement**

File: `apps/server/src/claude-replier.ts`

```ts
// apps/server/src/claude-replier.ts
// Builds a Claude prompt from persona+voice+chat tail and spawns the local `claude` CLI to generate a reply.

import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { readChatTail, personaPath, voicePath } from "@personae/persona";

export type ExecFn = (
  cmd: string,
  args: string[],
  stdin: string,
) => Promise<{ code: number; stdout: string; stderr: string }>;

const defaultExec: ExecFn = (cmd, args, stdin) =>
  new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "",
      stderr = "";
    p.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    p.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    p.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    p.stdin.write(stdin);
    p.stdin.end();
  });

async function loadIfExists(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return "";
  }
}

async function buildPrompt(avatar: string, handle: string): Promise<string> {
  const [persona, voice, tail] = await Promise.all([
    loadIfExists(personaPath(avatar)),
    loadIfExists(voicePath(avatar)),
    readChatTail(avatar, "instagram", handle, 20),
  ]);
  const transcript = tail.map((m) => `${m.dir === "in" ? "them" : "you"}: ${m.text}`).join("\n");
  return [
    "You are roleplaying as a character described below. Reply to the last incoming message.",
    "",
    "# Persona",
    persona || "(none)",
    "",
    "# Voice rules",
    voice || "(none)",
    "",
    "# Recent transcript",
    transcript,
    "",
    "Output ONLY the reply text, nothing else. One or two short sentences max. No quotes, no preamble.",
  ].join("\n");
}

export async function generateReply(
  avatar: string,
  handle: string,
  opts: { exec?: ExecFn } = {},
): Promise<string> {
  const exec = opts.exec ?? defaultExec;
  const prompt = await buildPrompt(avatar, handle);
  const { code, stdout, stderr } = await exec("claude", ["-p", "-"], prompt);
  if (code !== 0) throw new Error(`claude exit ${code}: ${stderr.trim()}`);
  const reply = stdout.trim();
  if (!reply) throw new Error("claude returned empty reply");
  return reply;
}
```

Run: `pnpm --filter @personae/server vitest run tests/claude-replier.test.ts`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/server/src/claude-replier.ts apps/server/tests/claude-replier.test.ts
git commit -m "feat(phase-6): claude-cli replier (persona+voice+chat tail)"
```

---

### Task 11: Auto-reply trigger in ig-handler (TDD) + config toggle

**Files:**

- Modify: `apps/server/src/ig-handler.ts` — call `generateReply` when auto-reply enabled
- Modify: `apps/server/src/index.ts` — pass `pushOutbound` + `autoReply` flag into the handler
- Test: extend `apps/server/tests/ig-handler.test.ts`

- [ ] **Step 1: Extend the test**

Append to `apps/server/tests/ig-handler.test.ts`:

```ts
import { generateReply as _gen } from "../src/claude-replier.js";
import { vi } from "vitest";

describe("processInboundDM with auto-reply", () => {
  it("calls generateReply and pushes outbound when autoReply=true", async () => {
    const pushed: unknown[] = [];
    const replier = vi.fn(async () => "hi there");
    await processInboundDM(
      "maya",
      {
        type: "inbound_dm",
        platform: "instagram",
        thread_url: "u",
        sender_handle: "j",
        sender_display: "J",
        text: "yo",
        marker_present: false,
        occurred_at_ms: 1,
      },
      { autoReply: true, replier, pushOutbound: (m) => pushed.push(m) },
    );
    expect(replier).toHaveBeenCalledWith("maya", "j");
    expect(pushed).toHaveLength(1);
    expect((pushed[0] as { text: string }).text).toBe("hi there");
  });

  it("does not call generateReply when autoReply=false", async () => {
    const replier = vi.fn(async () => "x");
    await processInboundDM(
      "maya",
      {
        type: "inbound_dm",
        platform: "instagram",
        thread_url: "u",
        sender_handle: "j",
        sender_display: "J",
        text: "yo",
        marker_present: false,
        occurred_at_ms: 1,
      },
      { autoReply: false, replier, pushOutbound: () => {} },
    );
    expect(replier).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test, FAIL**

`pnpm --filter @personae/server vitest run tests/ig-handler.test.ts`

- [ ] **Step 3: Update ig-handler.ts**

```ts
// apps/server/src/ig-handler.ts
// Inbound DM pipeline: identity resolve → person creation → chat.jsonl append → optional auto-reply.

import type { InboundDmMsg, OutboundReplyMsg } from "@personae/extension-bridge";
import { appendMessage, createPerson, resolveIdentity } from "@personae/persona";

export interface InboundOpts {
  autoReply?: boolean;
  replier?: (avatar: string, handle: string) => Promise<string>;
  pushOutbound?: (m: OutboundReplyMsg) => void;
}

const MARKER = "​";

export async function processInboundDM(
  avatarName: string,
  dm: InboundDmMsg,
  opts: InboundOpts = {},
): Promise<void> {
  let personId = await resolveIdentity(avatarName, "instagram", dm.sender_handle);
  if (!personId) personId = await createPerson(avatarName, "instagram", dm.sender_handle);
  await appendMessage(avatarName, "instagram", dm.sender_handle, {
    ts: new Date(dm.occurred_at_ms).toISOString(),
    dir: "in",
    text: dm.text,
  });
  if (!opts.autoReply || !opts.replier || !opts.pushOutbound) return;
  const text = await opts.replier(avatarName, dm.sender_handle);
  await appendMessage(avatarName, "instagram", dm.sender_handle, {
    ts: new Date().toISOString(),
    dir: "out",
    text,
  });
  opts.pushOutbound({
    type: "outbound_reply",
    platform: "instagram",
    thread_url: dm.thread_url,
    sender_handle: dm.sender_handle,
    text,
    marker: MARKER,
  });
}
```

Run: `pnpm --filter @personae/server vitest run tests/ig-handler.test.ts`
Expected: PASS, all cases.

- [ ] **Step 4: Wire in index.ts**

Replace the `onInbound` callback:

```ts
import { generateReply } from "./claude-replier.js";

const autoReply = cfg.extension?.auto_reply === true;

bridge = new ExtensionBridge({
  secret,
  pairedAvatar: paired,
  queue: outboundQueue,
  onInbound: (m) => {
    void processInboundDM(paired, m, {
      autoReply,
      replier: generateReply,
      pushOutbound: (out) => bridge?.pushOutbound(out) ?? outboundQueue.enqueue(paired, out),
    }).catch((err) => warn("ig.handler.failed", { err: String(err) }));
  },
});
```

- [ ] **Step 5: Live smoke — Milestone D demo**

1. Edit `~/.personae/config.json` → set `"extension.auto_reply": true`.
2. Restart server.
3. From other account, DM the bot.
4. Within ~5–10s (Claude inference time), the bot replies automatically in the IG thread.
5. Verify chat.jsonl shows: `in` (incoming), `out` (auto-reply).
6. Open extension service-worker console: confirms `send_result.ok: true`.

If the reply text is off-tone: tweak `~/.personae/avatars/<avatar>/voice.md` and `persona.md` — those are the only knobs. The next inbound picks up the changes immediately.

- [ ] **Step 6: Commit**

```bash
git add apps/server/src/ig-handler.ts apps/server/src/index.ts apps/server/tests/ig-handler.test.ts
git commit -m "feat(phase-6): milestone D — auto-reply via local claude cli"
```

---

## Task 12: Sub-spec + plan index update

**Files:**

- Create: `docs/specs/2026-05-13-browser-extension-connector.md`
- Modify: `docs/plans/context.md`
- Modify: `docs/specs/context.md`

- [ ] **Step 1: Write the sub-spec**

File: `docs/specs/2026-05-13-browser-extension-connector.md`

```markdown
<!-- docs/specs/2026-05-13-browser-extension-connector.md -->
<!-- Sub-spec for the Phase 6 browser-extension platform connector. -->

---

title: Personae — Browser Extension Connector
date: 2026-05-13
status: Implemented (slice 1 — Instagram)
audience: operator, subagents

---

# Browser Extension Connector — Sub-Spec

## Purpose

Receive and send DMs on web-based platforms (Instagram first) by piggybacking on the operator's already-logged-in browser session. Avoids platform API auth/review. Generic across platforms: each platform is one content script.

## Architecture

- MV3 extension: background WS client + per-platform content scripts.
- Local server (`apps/server`) WS endpoint at `/ws/extension`.
- HMAC-signed envelopes on every message.
- Inbound flows into existing Phase 3 storage; outbound goes back to extension which simulates user typing.
- Auto-reply via shelling out to the local `claude` CLI.

## Security

- Server binds 127.0.0.1 only (existing behaviour).
- Shared secret generated server-side, written 0600, pasted into the extension popup once.
- Every WS message HMAC-signed; bad signatures close the socket.
- Extension never sees the operator's Anthropic API key — Claude is invoked locally by the server.

## Loop prevention

- Outbound text appended with `​` zero-width-space. DOM observer skips any inbound containing the marker.

## What's deferred to slice 2

- Telegram Web, X, Gmail content scripts (same architecture, different selectors).
- Firefox port.
- Group threads.
- Media DMs.
- Phase-5.5 generation engine replacing `claude-replier.ts`.

## Tests

- Unit (vitest):
  - `@personae/extension-bridge`: messages.test.ts, auth.test.ts
  - `@personae/extension`: selectors.test.ts, dom-observer.test.ts, dom-injector.test.ts (jsdom)
  - `apps/server`: ws-extension-bridge, outbound-queue, routes-extension-pairing, routes-instagram-send, ig-handler, claude-replier
- Manual smoke per milestone (A/B/C/D).

## Coverage targets

- `@personae/extension-bridge`: 90/85 (domain package per TESTING.md)
- `apps/server` new routes / handlers: 80
- Extension code: smoke + key interactive flows (per TESTING.md, no line target)
```

- [ ] **Step 2: Add to indices**

`docs/plans/context.md` — add:

```markdown
- `2026-05-13-phase-6-browser-extension-connector.md` — Phase 6 plan: browser-extension Instagram I/O + Claude-CLI auto-reply
- `2026-05-13-phase-6-slice-1-instagram-connector.md` — SUPERSEDED: Graph API approach replaced by browser-extension plan above
```

`docs/specs/context.md` — add:

```markdown
- `2026-05-13-browser-extension-connector.md` — Phase 6 sub-spec: browser-extension connector
```

- [ ] **Step 3: Commit**

```bash
git add docs/specs/2026-05-13-browser-extension-connector.md docs/specs/context.md docs/plans/context.md
git commit -m "docs(phase-6): browser-extension connector sub-spec + index updates"
```

---

## Task 13: Final cleanup, coverage, push

- [ ] **Step 1: Full workspace tests**

`pnpm -r vitest run` → all green.

- [ ] **Step 2: Typecheck**

`pnpm -r exec tsc -b` → no errors.

- [ ] **Step 3: Coverage thresholds**

- `pnpm --filter @personae/extension-bridge vitest run --coverage` → lines ≥ 90, branches ≥ 85.
- `pnpm --filter @personae/server vitest run --coverage` → new files ≥ 80 lines.
- `pnpm --filter @personae/extension vitest run` → all green (no coverage target).

- [ ] **Step 4: Pre-commit hooks pass**

`git diff main --name-only | xargs pnpm exec oxlint` → no errors.
Resolve any file-header / context.md / TS issues the custom checks flag.

- [ ] **Step 5: Push**

```bash
git push -u origin <branch>
```

---

## Appendix A — Business Suite selector reference (captured 2026-05-13)

This appendix anchors Task 6 (`selectors.ts`), Task 7 (handler), and Task 8 (`dom-injector.ts`) to actual DOM landmarks observed in a live Business Suite inbox. Each entry lists the **anchor** to query and the **rationale** for why it is stable.

### A.1 The conversation list (left pane)

| Concern                      | Anchor                                                                             | Notes                                                                                                                 |
| ---------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Thread list root             | `[data-pagelet="GenericThreadListView"]`                                           | Stable React pagelet name.                                                                                            |
| Each thread row              | `[data-surface*="bizweb_inbox:thread_list/thread_row"]`                            | The `data-surface` value ends in `/thread_rowN`. The N is render-order, not stable across reloads — don't rely on it. |
| Contact display name         | inside the row: `[data-surface$="/lib:thread_title"]` → `innerText`                | E.g. `"Gerald O'Gorman"`, `"Ron Distransky"`, `"谭珍珍"`.                                                             |
| Last-message preview         | row → first descendant `div._4ik4._4ik5` after the title block                     | Truncated to one line by CSS.                                                                                         |
| Last-activity unix timestamp | row → `abbr.timestamp[data-utime]` → `parseFloat * 1000`                           | Provider-owned exact unix seconds. Far more stable than parsing `"Today"`/`"Tue"`.                                    |
| Channel of the row           | row → `img[alt]` next to avatar with `alt` ∈ `{"Instagram","Facebook","WhatsApp"}` | Same image asset Business Suite uses for the channel badge dot.                                                       |
| Avatar URL                   | row → first `img.img` (not the channel badge) → `src`                              | Useful for displaying in our own UI later.                                                                            |

### A.2 The channel filter tabs (top of inbox)

| Tab                     | Anchor                                                     |
| ----------------------- | ---------------------------------------------------------- |
| All messages            | `[data-surface$="/channel_selector/lib:all"]`              |
| Messenger (FB Page DMs) | `[data-surface$="/channel_selector/lib:messenger"]`        |
| Instagram DMs           | `[data-surface$="/channel_selector/lib:instagram_direct"]` |
| Facebook comments       | `[data-surface$="/channel_selector/lib:facebook"]`         |
| Instagram comments      | `[data-surface$="/channel_selector/lib:instagram"]`        |

The currently selected tab has `aria-selected="true"`. The URLs also encode the channel: `thread_type=IG_MESSAGE` for IG DMs.

### A.3 The opened conversation pane (right pane)

| Concern                           | Anchor                                                                                                       | Notes                                                                                                                                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Per-platform conversation root    | `[data-pagelet="BizP13NInboxIGDirectDetailView"]` for IG DMs                                                 | Different pagelet name per channel; this also lets us infer the channel without parsing the URL. Expected analogues: `BizP13NInboxMessengerDetailView`, `BizP13NInboxWhatsAppDetailView` (verify when capturing those). |
| Message-list scroll region        | `[role="region"][aria-label*="Message list container"]`                                                      | The wrapper inside the conversation pane. The MutationObserver target.                                                                                                                                                  |
| Detail-view header (contact name) | `[data-pagelet="BizInboxDetailViewHeaderSectionWrapper"]` → `[role="heading"][aria-level="3"]` → `innerText` | E.g. `"Gerald O'Gorman"`.                                                                                                                                                                                               |

### A.4 Individual messages

**The key discovery:** every message bubble carries `data-message-id="mid.$<...>"` — Meta's internal message identifier. **Use this as our `ig_message_id`** and as the dedup key. No fingerprinting needed.

| Concern                        | Anchor                                                                                                             | Notes                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Any message bubble             | `[data-message-id^="mid.$"]`                                                                                       | Present on both inbound and outbound.                                        |
| Message text                   | message → descendant of the inner bubble, depth-first text-only innerText (skip `img`, `svg`, `a` href attributes) | Preserves emoji `<img alt="👋" ...>` as the emoji char by reading its `alt`. |
| Embedded reel/post share       | message → descendant `a[href*="instagram.com/reel"]` or `a[href*="instagram.com/p/"]`                              | Store the URL in `text` for now; rendering attachments is Phase 6 slice 4.   |
| Direction = outbound           | the message's container has a sibling `div` whose text content is exactly `"Sent"`, `"Delivered"`, or `"Seen"`     | Reliable in BS. Inbound messages never have this status row.                 |
| Direction = inbound (fallback) | message's parent contains an `img[alt=<contact-display-name>]`                                                     | The contact's avatar renders alongside their bubble.                         |
| Time marker between messages   | `div` with single child `span` containing only `H:MM` or `D MMM` text, and no `data-message-id`                    | Skip when iterating.                                                         |

### A.5 The composer + send

Business Suite uses Meta's **Lexical** editor for the input. This matters because Lexical owns its own React state — naive `textContent = ...` will be re-rendered away. We must dispatch the right events.

| Concern                             | Anchor                                                                                               | Notes                                                               |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Composer (input)                    | `[contenteditable="true"][role="textbox"][data-lexical-editor="true"]`                               | Placeholder is `"Reply on Instagram…"` / equivalent per channel.    |
| Empty-state placeholder             | composer descendant `<p dir="auto"><br></p>`                                                         | Visible when no text typed. Don't try to read this as message text. |
| Send button                         | `[aria-label="Submit"][role="button"]` near the composer                                             | The composer's form root contains this.                             |
| Attach / saved reply / like buttons | sibling `[role="button"]` with `aria-label` ∈ `{"Attach a file","Insert saved reply","Send a like"}` | Don't accidentally click these.                                     |

**Lexical-safe insertion pattern** (replaces Task 8's naive insertion path):

```ts
async function typeIntoLexicalComposer(composer: HTMLElement, textWithMarker: string): Promise<void> {
  composer.focus();
  // Lexical listens for the `beforeinput` event and the InputEvent type "insertFromPaste".
  // Programmatic paste with DataTransfer is the most reliable cross-platform method.
  const dt = new DataTransfer();
  dt.setData("text/plain", textWithMarker);
  composer.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  // Give Lexical one tick to flush state, then verify
  await new Promise((r) => setTimeout(r, 50));
}
```

If `paste` is ignored on a specific Business Suite build, fall back in order:

1. `composer.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertFromPaste", data: textWithMarker }));`
2. Last resort — synthesize keypresses via `document.execCommand("insertText", false, textWithMarker)`.

After insertion, wait for the Submit button to become enabled (it starts disabled with empty composer), then click it. Confirm send by polling for the composer to clear AND for a new `[data-message-id]` node to appear in the message list region within 2 seconds.

### A.6 Updated observer flow (supersedes Task 6's fingerprint approach)

```
on mount(conversationRoot = [data-pagelet="BizP13NInboxIGDirectDetailView"]):
  region = conversationRoot.querySelector('[role="region"][aria-label*="Message list"]')
  header = conversationRoot.querySelector('[data-pagelet="BizInboxDetailViewHeaderSectionWrapper"]')
  contact_display = header.querySelector('[role="heading"][aria-level="3"]').innerText
  contact_handle = derive from URL ?selected_item_id=... OR from contact_display (Phase 6 slice 1 uses display as handle; slice 2 wires resolution to IG profile lookups)

  seenIds = new Set<string>()
  for (msg of region.querySelectorAll('[data-message-id]')) seenIds.add(msg.dataset.messageId)

  new MutationObserver((muts) => {
    for (m of muts) for (node of m.addedNodes) {
      if (!(node instanceof HTMLElement)) continue
      for (msg of [node, ...node.querySelectorAll('[data-message-id]')]) {
        if (!msg.matches('[data-message-id]')) continue
        const id = msg.dataset.messageId
        if (seenIds.has(id)) continue
        seenIds.add(id)
        if (isOutbound(msg)) continue                    // skip our own + bot's
        const text = extractText(msg)                    // skip if empty + no attachments
        if (text.includes(MARKER)) continue              // loop prevention (extra safety)
        emit({
          ig_message_id: id,                             // ← use Meta's id directly
          sender_handle: contact_handle,
          sender_display: contact_display,
          text,
          marker_present: false,
          occurred_at_ms: Date.now(),
          // We could also read the time marker above this msg for a closer approximation,
          // but Date.now() at observation time is within ~1s and far simpler.
        })
      }
    }
  }).observe(region, { childList: true, subtree: true })

  // SPA navigation: re-bind when the URL's selected_item_id changes
```

`isOutbound(msg)`: walk up two parents, scan siblings for a `<div>` whose only text is `"Sent"`, `"Delivered"`, or `"Seen"`. If found → outbound.

### A.7 Channel detection per conversation

Use the conversation pane's pagelet name to fill the WS message's `platform` field:

```ts
function detectChannel(root: HTMLElement): "instagram" | "facebook" | "whatsapp" | null {
  if (root.querySelector('[data-pagelet="BizP13NInboxIGDirectDetailView"]')) return "instagram";
  if (root.querySelector('[data-pagelet="BizP13NInboxMessengerDetailView"]')) return "facebook";
  if (root.querySelector('[data-pagelet="BizP13NInboxWhatsAppDetailView"]')) return "whatsapp";
  return null;
}
```

(The Messenger and WhatsApp pagelet names are inferred; verify by capturing those panes when first targeting them.)

### A.8 Operator IDs confirmed for first deploy

For `~/.personae/config.json → extension`:

```json
"extension": {
  "paired_avatar": "<your avatar name — match ls ~/.personae/avatars/>",
  "business_id": "2345105089329389",
  "asset_id": "1073328389201381",
  "ig_handle": "_sasaki.rin",
  "auto_reply": false
}
```

The content script only needs `business_id` and `asset_id` to verify it is on the correct Business Suite session (compare against URL query params); the rest is server-side.

---

## Self-review checklist

- **Spec coverage:** Pairing (Tasks 1–5), inbound (Tasks 6–7), outbound (Tasks 8–9), auto-reply (Tasks 10–11), spec/docs (Task 12) — all ship-list items map to a task. ✓
- **Placeholders:** scanned — no "TBD" or "handle errors appropriately" remain. Every code step shows complete code. The HTML fixture step (Task 6.2) is necessarily a manual capture but the procedure is explicit. ✓
- **Type consistency:** `InboundDmMsg.sender_handle` used across observer (Task 6), handler (Task 7), send route (Task 9), and replier (Task 10). `OutboundReplyMsg.marker` consistent (`​`) across send route (Task 9), injector (Task 8), and observer skip (Task 6). `ExtensionBridge` API: `onOpen` / `onClose` / `onMessage` / `pushOutbound` / `isConnected` used consistently across Tasks 4, 5 (Step 10), 7, 9, 11. ✓
- **Existing-API references:** `appendMessage`, `resolveIdentity`, `createPerson`, `readChatTail`, `personaPath`, `voicePath`, `extensionSecretPath` (new in Task 4 Step 1) all match `packages/persona` exports at `phase-3-memory-identity` HEAD or are added in this plan. ✓
- **Test isolation:** each test creates a fresh `PERSONAE_HOME` tmpdir and an in-memory SQLite identity DB. No shared state between files. ✓
- **Pre-flight match:** the only operator-side prerequisite is `claude` CLI on PATH — confirmed in Pre-flight Step 2, no API tokens needed. ✓
- **Phase note:** plan explicitly flags it ships ahead of the original master-plan ordering (Phase 5.5 generation engine comes later), and identifies `claude-replier.ts` as the single swap point. ✓
