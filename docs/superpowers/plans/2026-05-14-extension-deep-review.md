<!-- docs/superpowers/plans/2026-05-14-extension-deep-review.md -->
<!-- Phased plan to walk the entension/ package, fix correctness bugs, dedup helpers, and refactor architecture. -->

# Extension Deep Review — Implementation Plan

> **For agentic workers:** Execute task-by-task. The user wants step-by-step confirmation between tasks. Stop after each task, show the diff, wait for approval before proceeding.

**Goal:** Walk the whole `extension/` package, fix correctness bugs first, then consolidate duplicated code, then improve readability and types.

**Architecture:** Three sequential phases. Phase 1 is bug-fixing (touch one module at a time, no cross-cutting refactors). Phase 2 introduces shared helpers and removes duplication. Phase 3 splits oversized files, tightens types, and improves the runtime-message contract.

**Tech Stack:** TypeScript, Chrome MV3 service worker, content scripts, React 19 popup, vitest + jsdom.

**Out of scope:** `packages/extension-bridge`, `apps/server`, `apps/web`, `apps/cli`. Scope is the `extension/` workspace only.

---

## Reading guide

- 🔴 = correctness bug confirmed by code path inspection.
- 🟠 = design smell that has bitten or will bite operationally.
- 🟡 = readability / type-safety improvement.

Severity drives ordering. Within a phase, tasks are independent unless `Blocked by:` is noted.

---

# Phase 1 — Critical correctness bugs

## Task 1.1: tab-supervisor counts worker tabs as the inbox monitor 🔴

**Severity:** highest. Worker tabs use `/latest/inbox/all/?...#personae-claim=...`. The supervisor's `INBOX_PATH_PREFIX = "/latest/inbox/all"` matches every worker tab. Consequences:

1. `ensureOne(inbox)` finds matches → never opens a real monitor tab if any worker is open. The inbox-list scraper would only run by accident.
2. `reloadOne(inbox)` reloads **every worker tab** every interval. If an `outbound_reply` is mid-type, the reload destroys the editor state and the send silently drops (worker re-bootstraps from hash but the in-flight payload is gone).

**Files:**

- Modify: `extension/src/background/services/tab-supervisor.ts`

- [ ] **Step 1: Add a worker-tab guard to `findMatchingTabs`**

The `inbox` def needs to exclude any URL whose fragment carries `#personae-claim=`. Add an `excludeHash` field to `MainTabDef` and check it alongside `excludePrefix`.

```ts
interface MainTabDef {
  label: "home" | "inbox" | "comments";
  url: string;
  prefix: string;
  excludePrefix?: string;
  excludeHashFragment?: string;
}

const MAIN_TABS: MainTabDef[] = [
  { label: "home", url: HOME_URL, prefix: HOME_PATH_PREFIX },
  { label: "inbox", url: INBOX_URL, prefix: INBOX_PATH_PREFIX, excludeHashFragment: "personae-claim=" },
  {
    label: "comments",
    url: COMMENTS_URL,
    prefix: COMMENTS_PATH_PREFIX,
    excludePrefix: COMMENTS_DIRECT_PATH_PREFIX,
  },
];
```

And inside `findMatchingTabs`:

```ts
const parsed = new URL(tab.url);
const path = parsed.pathname;
const hash = parsed.hash;
if (def.excludePrefix !== undefined && path.startsWith(def.excludePrefix)) continue;
if (def.excludeHashFragment !== undefined && hash.includes(def.excludeHashFragment)) continue;
if (!path.startsWith(def.prefix)) continue;
```

- [ ] **Step 2: Re-verify reload behaviour by inspection**

After the change, walk `reloadOne(inbox)` and `ensureOne(inbox)` in your head with one worker tab + one monitor tab open. Confirm: ensure is a no-op (monitor present), reload hits only the monitor. With zero monitors and one worker open: ensure opens a new monitor, reload still hits only the monitor.

- [ ] **Step 3: Commit**

```bash
git add extension/src/background/services/tab-supervisor.ts
git commit -m "fix(tab-supervisor): exclude worker tabs from inbox match"
```

---

## Task 1.2: `rebind_secret` skips half the boot sequence 🔴

**Severity:** high. After a fresh pair-and-rebind from the popup, the SW only starts `tab-supervisor`. Missing: `startIdleAlarm`, `startTabValidator`, `startReaperAlarm`, `reconcileFromStorage`. The duplicate `client.onMessage` handler also only forwards `refresh_request` — `outbound_reply` and `outbound_comment_reply` are dropped on the floor until a SW restart.

**Files:**

- Modify: `extension/src/background/index.ts:196-243` (boot) and `:457-491` (rebind_secret).

- [ ] **Step 1: Extract the "wire up a fresh client" logic into one helper**

Replace the body of `boot()` after `client = new WsClient(secret)` and the duplicate body in `rebind_secret` with a single `attachClientHandlers(client)` call.

```ts
function attachClientHandlers(c: WsClient): void {
  c.onState((s) => {
    const prev = lastState;
    lastState = s;
    if (prev !== "connected" && s === "connected") {
      log.info("background: ws connected — wiring services");
      void ensureMainTabs();
      startTabSupervisor();
      startIdleAlarm();
      startTabValidator({ listWorkerTabs, closeWorkerTab });
      startReaperAlarm();
      void reconcileFromStorage();
    }
  });
  c.onMessage((m) => {
    if (m.type === "refresh_request") {
      log.info("background: refresh_request", { scope: m.scope, thread_key: m.thread_key });
      void dispatchRefresh(m);
    } else if (m.type === "outbound_reply") {
      log.info("background: outbound_reply", {
        sender_handle: m.sender_handle,
        text_preview: m.text.slice(0, 40),
      });
      void dispatchOutboundReply(m);
    } else if (m.type === "outbound_comment_reply") {
      log.info("background: outbound_comment_reply", {
        meta_post_id: m.meta_post_id,
        commenter_handle: m.commenter_handle,
        text_preview: m.text.slice(0, 40),
      });
      void dispatchOutboundCommentReply(m);
    }
  });
}
```

Call it from both `boot()` and the `rebind_secret` "create new client" branch.

- [ ] **Step 2: Confirm the start\* helpers are idempotent**

Each `start*Alarm` calls `chrome.alarms.create` which replaces any existing alarm of the same name — safe to call twice. `startTabValidator` overwrites `deps` — safe. `startTabSupervisor` creates the two ensure/reload alarms — safe. No code change needed; just verify by reading the start functions.

- [ ] **Step 3: Commit**

```bash
git add extension/src/background/index.ts
git commit -m "fix(background): rebind_secret wires up all services"
```

---

## Task 1.3: triple boot race at SW startup 🔴

**Severity:** high. `extension/src/background/index.ts:553-554` calls `void scheduleAlarms(); void boot();` at module top level. `onStartup` and `onInstalled` (lines 523-533) also call them. On extension install, all three fire. Each `boot()` reads the secret and creates a `WsClient` — three parallel client instances can race; each one's `onclose` schedules a reconnect.

**Files:**

- Modify: `extension/src/background/index.ts`

- [ ] **Step 1: Replace top-level + lifecycle handlers with a single guarded entry**

Add a module-level `bootPromise` and only run boot once per SW lifetime.

```ts
let bootPromise: Promise<void> | null = null;
function bootOnce(): Promise<void> {
  if (bootPromise !== null) return bootPromise;
  bootPromise = boot().catch((e) => {
    log.warn("background: boot failed", e);
    bootPromise = null; // allow retry
  });
  return bootPromise;
}
```

Replace every `void boot()` call site (including in `onStartup`, `onInstalled`, the keepalive `onConnect`, and the bottom-of-file top-level) with `void bootOnce()`.

`scheduleAlarms()` is idempotent (alarm names replace). Leave the top-level + lifecycle calls as-is for that.

- [ ] **Step 2: Confirm `ensureConnected` still nudges**

The `KEEPALIVE_ALARM` handler calls `ensureConnected`, which calls `boot()` directly when `!client`. Change that call site to `bootOnce()` too.

- [ ] **Step 3: Commit**

```bash
git add extension/src/background/index.ts
git commit -m "fix(background): guard boot with bootOnce to prevent concurrent inits"
```

---

## Task 1.3b: WS reconnect has no cancellation token 🟠

**Severity:** medium. `ws-client.ts:111` schedules `setTimeout(connect, backoff)` on close. If `setSecret` is called between the close and the timeout firing, it triggers `connect()` directly (when `ws === null`). Both reconnects now run — two parallel WebSocket attempts; one wins, the other's `onclose` schedules yet another reconnect with a doubled backoff.

**Files:**

- Modify: `extension/src/background/ws-client.ts`

- [ ] **Step 1: Track the reconnect timer; cancel on manual reconnect**

```ts
private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

private scheduleReconnect(): void {
  if (this.reconnectTimer !== null) return; // already scheduled
  this.reconnectTimer = setTimeout(() => {
    this.reconnectTimer = null;
    this.connect();
  }, this.backoff);
  this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
}

private cancelReconnect(): void {
  if (this.reconnectTimer !== null) {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }
}
```

Call `scheduleReconnect()` from `onclose` and `cancelReconnect()` from `setSecret` (before initiating a fresh connect) and from `connect()` (top of method).

- [ ] **Step 2: Commit**

```bash
git add extension/src/background/ws-client.ts
git commit -m "fix(ws-client): cancellable reconnect timer"
```

---

## Task 1.4: WS send ordering can interleave under back-to-back sends 🔴

**Severity:** medium-high. `WsClient.send` increments `seq` synchronously but the actual `ws.send(envelope)` is awaited after async HMAC signing. Two sends fired ~1ms apart can land on the wire out of order if signing latency differs. The server's seq check would either reject the older one or get confused about ordering.

**Files:**

- Modify: `extension/src/background/ws-client.ts:53-62`

- [ ] **Step 1: Add a per-client send queue**

Maintain a tail promise; each `send()` chains its sign-and-write onto the tail so wire-order matches caller-order.

```ts
private sendTail: Promise<void> = Promise.resolve();

send(payload: WsMessage): void {
  if (this.ws?.readyState !== WebSocket.OPEN) {
    log.warn("ws: send skipped — socket not open", { type: payload.type, state: this.state });
    return;
  }
  const seq = ++this.seq;
  log.info("ws: send", { type: payload.type, seq });
  this.sendTail = this.sendTail.then(async () => {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    try {
      const env = await signEnvelopeBrowser({ seq, payload }, this.secret);
      this.ws.send(JSON.stringify(env));
    } catch (err) {
      log.warn("ws: send/sign failed", { seq, err: String(err) });
    }
  });
}
```

- [ ] **Step 2: Reset the tail AND seq on reconnect**

Reset `sendTail = Promise.resolve()` and `seq = 0` in `connect`'s `onopen` (before sending hello) so each new socket starts with seq=1. Mirrors server-side per-connection sequence tracking.

Also reset both in `setSecret` (after the close gate) — a tail rooted on the previous socket's queue can't drain after the close.

- [ ] **Step 3: Commit**

```bash
git add extension/src/background/ws-client.ts
git commit -m "fix(ws-client): serialize send queue so wire order matches seq"
```

---

## Task 1.5: scraper ticks can overlap 🔴

**Severity:** medium-high. `comments-monitor.ts` setInterval(60s) fires another tick even if the previous `scrapeAllPostDetails` (up to 15 posts × ~8s = 120s) is still running. Two overlapping passes click different posts simultaneously, corrupting the `prevMetaId` state. Same risk in `thread-scraper.ts` (10s interval, `pollForRow` can take 30s).

**Files:**

- Modify: `extension/src/content/comments-monitor.ts`
- Modify: `extension/src/content/thread-scraper.ts`

- [ ] **Step 1: Add a "tick busy" guard to `comments-monitor.ts`**

```ts
let tickInFlight = false;
const tick = async (): Promise<void> => {
  if (tickInFlight) {
    log.info("comments-monitor: skipping tick — previous still running");
    return;
  }
  tickInFlight = true;
  try {
    // ...existing body...
  } finally {
    tickInFlight = false;
  }
};
```

- [ ] **Step 2: Same guard in `thread-scraper.ts`**

Wrap the inner `tick` closure with the same `inFlight` flag.

- [ ] **Step 3: Confirm `triggerTick()` honours the guard**

The exported `triggerTick` should call `tick()` which now no-ops if `inFlight`. That's the correct behaviour — operator-triggered refresh during a long pass should skip rather than pile on.

- [ ] **Step 4: Commit**

```bash
git add extension/src/content/comments-monitor.ts extension/src/content/thread-scraper.ts
git commit -m "fix(scrapers): skip overlapping ticks"
```

---

## Task 1.6: ActivityKind / Role type union is incomplete 🟠

**Severity:** medium. `tsc --noEmit` currently reports 6 errors in `comments-monitor.ts` and several in `thread-scraper.ts` because `widget.recordActivity("post_detail", …)` and friends aren't in the union. Type checking is effectively broken for the widget API. Fix surfaces every other place we're feeding the widget a string that isn't typed.

**Files:**

- Modify: `extension/src/content/status-widget.ts`
- Modify: `extension/src/content/comments-monitor.ts` (only if rename needed; current calls already match expected new union)

- [ ] **Step 1: Audit every `recordActivity` and `setRole` call site**

```bash
grep -rn "recordActivity\|setRole(" extension/src/content/
```

Build the complete union:

```ts
export type Role = "monitor" | "worker" | "home" | "comments_monitor" | "unknown";
export type ActivityKind =
  | "inbox_list"
  | "thread_messages"
  | "home_snapshot"
  | "row_click"
  | "detail_ready"
  | "post_detail"
  | "post_refresh"
  | "comments_post_list"
  | "post_details_starting"
  | "post_details_done";
```

- [ ] **Step 2: Update the union in status-widget.ts**

- [ ] **Step 3: Update the totalPushes counter in `recordActivity` if needed**

Currently increments only for `thread_messages | inbox_list | home_snapshot`. Decide whether `post_detail` and `comments_post_list` should also count. Recommendation: yes for `post_detail` (it's a WS push), no for the rest.

- [ ] **Step 4: Run typecheck**

```bash
pnpm -F @personae/extension exec tsc --noEmit 2>&1 | head -20
```

Expected: the 6 widget-related errors gone. The `thread-scraper.ts` errors are a separate fix in Task 1.7.

- [ ] **Step 5: Commit**

```bash
git add extension/src/content/status-widget.ts
git commit -m "fix(status-widget): complete ActivityKind/Role union"
```

---

## Task 1.7a: HMAC verify is asymmetric with server-side sign 🔴

**Severity:** highest (latent). Server's `packages/extension-bridge/src/auth.ts:26-44` has a deliberate comment: HMAC must be computed over the AS-RECEIVED payload because zod's parser reorders keys to schema-order. The browser's `hmac.ts:47` does the opposite — `JSON.stringify({ seq, payload: parsed.data })`. Today this works because incoming wire bytes happen to be schema-ordered; the day the server refactors any message constructor to use conditional spread or differs from schema order, every extension verify fails with `auth_failed` and the client closes the socket with `auth_failed` gate engaged — no automatic recovery.

**Files:**

- Modify: `extension/src/shared/hmac.ts:39-54`

- [ ] **Step 1: Sign verification over `env.payload`, not `parsed.data`**

```ts
export async function verifyEnvelopeBrowser(
  env: Envelope,
  secret: string,
): Promise<{ seq: number; payload: WsMessage } | null> {
  if (typeof env?.sig !== "string" || env.sig.length === 0) return null;
  // Match server-side semantics (see packages/extension-bridge/src/auth.ts):
  // compute HMAC over the AS-RECEIVED payload object so insertion order is
  // preserved. Parse with zod AFTER, purely for type safety.
  const canonical = JSON.stringify({ seq: env.seq, payload: env.payload });
  const key = await importKey(secret);
  const sigBytes = hexToBytes(env.sig);
  if (sigBytes === null) return null;
  const ok = await crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(canonical));
  if (!ok) return null;
  const parsed = parseMessage(env.payload);
  if (!parsed.success) return null;
  return { seq: env.seq, payload: parsed.data };
}
```

- [ ] **Step 2: Add a regression test**

Add a vitest that signs a message with `signEnvelope` (server-side) where one object key intentionally precedes another in the schema. Verify with `verifyEnvelopeBrowser` and assert it returns the parsed message. Without the fix, the test fails.

```ts
// extension/tests/hmac-symmetry.test.ts
import { describe, it, expect } from "vitest";
import { signEnvelope } from "@personae/extension-bridge";
import { verifyEnvelopeBrowser } from "../src/shared/hmac.js";

describe("hmac symmetry with server", () => {
  it("verifies a server-signed envelope where field order != schema order", async () => {
    const secret = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    // Construct payload with keys deliberately out of schema order
    const raw = { type: "refresh_request" as const, thread_key: "x", scope: "thread" as const };
    const env = signEnvelope({ seq: 1, payload: raw }, secret);
    const result = await verifyEnvelopeBrowser(env, secret);
    expect(result).not.toBeNull();
    expect(result?.payload.type).toBe("refresh_request");
  });
});
```

- [ ] **Step 3: Commit**

```bash
git add extension/src/shared/hmac.ts extension/tests/hmac-symmetry.test.ts
git commit -m "fix(hmac): verify over wire payload to match server signing"
```

---

## Task 1.7b: reconcileFromStorage evicts what it just reattached 🔴

**Severity:** high. `worker-tabs.ts:229-270`. `intendedSenders` is unbounded — written to storage on every `addIntended` call. If a session ran with 15+ senders before LRU eviction trimmed them down, the next SW boot reads back the full set. Reconcile reattaches the surviving 3 worker tabs (all with `lastActivityAt = Date.now()` set in the same loop), then spawns the missing 12. At spawn #8 we hit `MAX_WORKER_TABS = 10` and `evictLruIfNeeded` picks the LRU — which is one of the tabs we _just reattached_ (its `lastActivityAt` is microseconds older than the freshly-spawned ones).

The fix has two parts: (a) cap `intendedSenders` to `MAX_WORKER_TABS` at write time so we never persist a set larger than we can host, (b) on reconcile, prefer reattachment over respawn by NOT spawning beyond the cap.

**Files:**

- Modify: `extension/src/background/services/worker-tabs.ts`

- [ ] **Step 1: Cap intendedSenders at MAX_WORKER_TABS**

In `addIntended`:

```ts
function addIntended(sender: string): void {
  if (intendedSenders.has(sender)) return;
  intendedSenders.add(sender);
  if (intendedSenders.size > MAX_WORKER_TABS) {
    // Drop the oldest intent that doesn't have a live tab. Live-tab senders
    // get a pass (LRU eviction handles those separately).
    for (const s of Array.from(intendedSenders)) {
      if (bySender.has(s)) continue;
      intendedSenders.delete(s);
      log.info("worker-tabs: dropping oldest intent over cap", { sender: s });
      break;
    }
  }
  void persistIntended();
}
```

- [ ] **Step 2: Cap the respawn loop in reconcile**

```ts
let openCount = bySender.size;
for (const sender of intendedSenders) {
  if (bySender.has(sender)) continue;
  if (openCount >= MAX_WORKER_TABS) {
    log.info("worker-tabs: reconcile — at cap, deferring respawn", { sender });
    continue;
  }
  log.info("worker-tabs: reconcile — respawning missing intended tab", { sender });
  await spawnWorkerTab(sender);
  openCount++;
}
```

- [ ] **Step 3: Stagger lastActivityAt on reattach so eviction isn't a coin-flip**

When reattaching in reconcile, give each reattached record a slightly older `lastActivityAt` (e.g. `Date.now() - 1000`) so they sort consistently and respawned tabs are LRU-younger than reattached ones. Better still: don't even reach eviction (Step 2 already prevents it), but this is defensive.

- [ ] **Step 4: Commit**

```bash
git add extension/src/background/services/worker-tabs.ts
git commit -m "fix(worker-tabs): cap intendedSenders + prevent reconcile self-eviction"
```

---

## Task 1.7: `thread-scraper.ts` direction inheritance has unsound types 🟠

**Severity:** medium. TS errors at `:335,9` and `:342,9` — `dirs[j]` is `"in" | "out" | null | undefined` because array index access in `noUncheckedIndexedAccess` mode returns `T | undefined`, but the union only allows `"in" | "out" | null`. Logic happens to be correct because we test `!== null` first, but TS doesn't narrow. Also `thread-scraper.ts:136 sibling` is implicitly any due to a self-referential closure type.

**Files:**

- Modify: `extension/src/content/thread-scraper.ts:131-156` (findPrecedingTsLabel) and `:325-347` (direction inheritance pass)

- [ ] **Step 1: Type the `dirs` array narrowing explicitly**

```ts
for (let i = 0; i < dirs.length; i++) {
  if (dirs[i] !== null) continue;
  let inherited: "in" | "out" | null = null;
  for (let j = i + 1; j < dirs.length; j++) {
    const d = dirs[j];
    if (d !== null && d !== undefined) {
      inherited = d;
      break;
    }
  }
  if (inherited === null) {
    for (let j = i - 1; j >= 0; j--) {
      const d = dirs[j];
      if (d !== null && d !== undefined) {
        inherited = d;
        break;
      }
    }
  }
  dirs[i] = inherited ?? "in";
}
```

- [ ] **Step 2: Annotate `node` and `sibling` types in `findPrecedingTsLabel`**

```ts
function findPrecedingTsLabel(messageEl: HTMLElement, region: HTMLElement): string | undefined {
  let node: Element | null = messageEl;
  while (node !== null && node !== region) {
    const sibling: Element | null = node.previousElementSibling;
    if (sibling !== null) {
      const labelInTree = sibling.querySelector<HTMLElement>(".x2b8uid");
      // ...rest unchanged...
    }
    node = node.parentElement;
  }
  return undefined;
}
```

- [ ] **Step 3: Run typecheck**

```bash
pnpm -F @personae/extension exec tsc --noEmit 2>&1 | grep "thread-scraper"
```

Expected: no thread-scraper errors.

- [ ] **Step 4: Commit**

```bash
git add extension/src/content/thread-scraper.ts
git commit -m "fix(thread-scraper): tighten direction inheritance types"
```

---

# Phase 2 — Shared helpers + dedup

## Task 2.1: Extract `extensionContextAlive`, `sleep`, `text` to shared 🟠

**Severity:** maintenance. `extensionContextAlive` is duplicated in 6 files with the same body and a comment claiming "each module is independently invalidated." That comment is wrong — content scripts share an ES module graph; one import is enough. `sleep` and `text` are each duplicated 6+ times.

**Files:**

- Create: `extension/src/shared/dom.ts`
- Create: `extension/src/shared/runtime-guard.ts`
- Modify: every content script + dm-sender + comment-sender + comment-scraper + comments-monitor + thread-scraper + inbox-list-scraper + home-scraper + business-suite + chat-validator

- [ ] **Step 1: Create `shared/runtime-guard.ts`**

```ts
// extension/src/shared/runtime-guard.ts
// True when the SW is still reachable. After an extension reload, old
// content scripts in already-open tabs are orphaned and chrome.runtime
// becomes unusable — content scripts use this to bail out of timer loops
// rather than spam the console with "Extension context invalidated".
export function extensionContextAlive(): boolean {
  try {
    return typeof chrome !== "undefined" && chrome.runtime?.id !== undefined;
  } catch {
    return false;
  }
}
```

- [ ] **Step 2: Create `shared/dom.ts`**

```ts
// extension/src/shared/dom.ts
// Tiny DOM helpers used by every content script.

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function text(el: Element | null | undefined): string {
  return el?.textContent?.trim() ?? "";
}
```

- [ ] **Step 3: Add a context-safe sendMessage helper**

Many content-script call sites do `void chrome.runtime.sendMessage(...)` with no try/catch. After extension reload, this throws synchronously. Add:

```ts
// extension/src/shared/runtime-guard.ts (append)
export function safeSendMessage<T = unknown>(message: unknown): Promise<T | null> {
  if (!extensionContextAlive()) return Promise.resolve(null);
  try {
    return (chrome.runtime.sendMessage(message) as Promise<T>).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}
```

Replace `void chrome.runtime.sendMessage(...)` with `void safeSendMessage(...)` at every fire-and-forget call site (thread-scraper, inbox-list-scraper, home-scraper, comments-monitor, chat-validator). Keep the awaiting call sites (`await chrome.runtime.sendMessage(...)`) as plain calls — those already need explicit handling.

- [ ] **Step 4: Replace each duplicated function with an import**

For every content-script file that defines its own `sleep`/`text`/`extensionContextAlive`, delete the local definition and add the import. Pattern:

```ts
import { extensionContextAlive, safeSendMessage } from "../shared/runtime-guard.js";
import { sleep, text } from "../shared/dom.js";
```

- [ ] **Step 5: Re-run typecheck**

```bash
pnpm -F @personae/extension exec tsc --noEmit
```

- [ ] **Step 6: Commit**

```bash
git add extension/src/shared/dom.ts extension/src/shared/runtime-guard.ts extension/src/content/
git commit -m "refactor(content): extract shared dom + runtime-guard helpers"
```

---

## Task 2.2: Centralize the personae-claim URL parser 🟠

`worker-tabs.ts:214 readClaimFromUrl` and `business-suite.ts:106 hashClaimMatch` and `thread-scraper.ts:50 readClaimFromHash` each parse `#personae-claim=...` with slightly different regexes. Consolidate.

**Files:**

- Create: `extension/src/shared/claim.ts`
- Modify: `worker-tabs.ts`, `business-suite.ts`, `thread-scraper.ts`

- [ ] **Step 1: Create `shared/claim.ts`**

```ts
// extension/src/shared/claim.ts
// Helpers for the worker-tab personae-claim URL fragment. The SW writes the
// fragment when it spawns a worker tab; the content script reads it to know
// which thread to click.

export const CLAIM_PARAM = "personae-claim";
const CLAIM_RE = /(?:^|[#&])personae-claim=([^&]+)/;

export function readClaim(urlOrHash: string): string | null {
  const m = CLAIM_RE.exec(urlOrHash);
  if (m === null || m[1] === undefined) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

export function writeClaim(baseUrl: string, sender: string): string {
  const sep = baseUrl.includes("#") ? "&" : "#";
  return `${baseUrl}${sep}${CLAIM_PARAM}=${encodeURIComponent(sender)}`;
}
```

- [ ] **Step 2: Replace `workerUrl` and the three readers**

In `worker-tabs.ts`:

```ts
import { readClaim, writeClaim } from "../../shared/claim.js";
function workerUrl(sender_name: string): string {
  return writeClaim(BASE_URL, sender_name);
}
// readClaimFromUrl removed; callers use readClaim(tab.url)
```

In `business-suite.ts`:

```ts
import { readClaim } from "../shared/claim.js";
const claim = readClaim(location.hash);
if (claim !== null) {
  bootWorker(widget, claim);
} else {
  /* ask SW */
}
```

In `thread-scraper.ts`:

```ts
import { readClaim } from "../shared/claim.js";
function readClaimFromHash(): string | null {
  return readClaim(location.hash);
}
```

- [ ] **Step 3: Commit**

```bash
git add extension/src/shared/claim.ts extension/src/background/services/worker-tabs.ts extension/src/content/business-suite.ts extension/src/content/thread-scraper.ts
git commit -m "refactor(claim): centralize personae-claim URL parser"
```

---

## Task 2.3: Move BS account IDs to a config module 🟠

Hardcoded `business_id=2345105089329389` + `asset_id=1073328389201381` appears in `worker-tabs.ts:32` and three constants in `tab-supervisor.ts:23-28`. Reference memory `business_suite_ids.md` already documents these IDs as scoped to `@_sasaki.rin`. Centralize so a future multi-account refactor is one file's worth of work.

**Files:**

- Create: `extension/src/background/config.ts`
- Modify: `worker-tabs.ts`, `tab-supervisor.ts`

- [ ] **Step 1: Create `background/config.ts`**

```ts
// extension/src/background/config.ts
// Operator-account configuration. For v1 these are hardcoded to the
// @_sasaki.rin asset; v2 will read from chrome.storage so the popup
// can switch accounts without rebuilding.

export const BUSINESS_ID = "2345105089329389";
export const ASSET_ID = "1073328389201381";

const BASE = "https://business.facebook.com/latest";
const QS = `?business_id=${BUSINESS_ID}&asset_id=${ASSET_ID}`;

export const URLS = {
  home: `${BASE}/home${QS}&nav_ref=bm_home_redirect`.replace("&nav_ref", "&nav_ref"), // preserves order
  inboxAll: `${BASE}/inbox/all/${QS}`,
  inboxInstagramComments: `${BASE}/inbox/instagram${QS.replace("?", "?").replace(/^\?/, "?")}`,
} as const;
```

(Simpler version: just three string constants. Cosmetic — keep whichever is cleaner.)

- [ ] **Step 2: Replace the inline URL constants in `tab-supervisor.ts` and `worker-tabs.ts`**

- [ ] **Step 3: Commit**

```bash
git add extension/src/background/config.ts extension/src/background/services/
git commit -m "refactor(config): centralize business/asset IDs"
```

---

## Task 2.4: Standardize chrome.storage keys 🟡

Keys are inconsistent: `secret` (no prefix), `personae:intended_senders`, `personae:main_tab_reload_minutes`, `personae:main_tabs_last_reload_at`. Rename `secret` → `personae:secret`. Provide a migration that copies the old key on first read.

**Files:**

- Modify: `extension/src/shared/storage.ts`

- [ ] **Step 1: Rename and add migration**

```ts
const KEYS = { secret: "personae:secret" } as const;
const LEGACY_SECRET_KEY = "secret";

export async function getSecret(): Promise<string | null> {
  const { [KEYS.secret]: s, [LEGACY_SECRET_KEY]: legacy } = await chrome.storage.local.get([
    KEYS.secret,
    LEGACY_SECRET_KEY,
  ]);
  const secret =
    typeof s === "string" && s.length > 0
      ? s
      : typeof legacy === "string" && legacy.length > 0
        ? legacy
        : null;
  if (secret && typeof legacy === "string" && !s) {
    await chrome.storage.local.set({ [KEYS.secret]: legacy });
    await chrome.storage.local.remove(LEGACY_SECRET_KEY);
    log.info("storage: migrated legacy secret key");
  }
  return secret;
}
```

- [ ] **Step 2: Commit**

```bash
git add extension/src/shared/storage.ts
git commit -m "refactor(storage): namespace secret key as personae:secret"
```

---

## Task 2.5: One `onMessage` dispatcher per script 🟠

`background/index.ts:341` is a 150-line `chrome.runtime.onMessage` listener with a chain of `if (msg?.kind === ...)` branches that all return `true`. Refactor into a kind→handler map.

**Files:**

- Modify: `extension/src/background/index.ts`

- [ ] **Step 1: Define a handler-map type**

```ts
type Handler<Req, Resp> = (req: Req, sender: chrome.runtime.MessageSender) => Promise<Resp> | Resp;
```

- [ ] **Step 2: Replace the giant listener with a map + dispatcher**

```ts
const handlers: Record<string, Handler<any, any>> = {
  get_state: () => ({ state: lastState }),
  get_reload_interval: async () => ({ minutes: await getReloadIntervalMinutes() }),
  set_reload_interval: async (req) => {
    await setReloadIntervalMinutes(req.minutes);
    return { ok: true };
  },
  reload_main_tabs_now: () => reloadMainTabsNow(),
  ensure_main_tabs_now: async () => {
    await ensureMainTabs();
    return { ok: true };
  },
  home_snapshot: (req) => {
    forwardWs("home_snapshot", req.payload);
    return { ok: true };
  },
  // ...etc
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const kind = typeof msg?.kind === "string" ? msg.kind : "";
  const handler = handlers[kind];
  if (!handler) return false;
  log.info("background: runtime.onMessage", { kind, fromTabId: sender.tab?.id ?? null });
  Promise.resolve(handler(msg, sender))
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: String(err) }));
  return true;
});
```

- [ ] **Step 3: Commit**

```bash
git add extension/src/background/index.ts
git commit -m "refactor(background): replace onMessage chain with handler map"
```

---

# Phase 3 — Architecture + readability

## Task 3.1: Split `background/index.ts` (554 lines) 🟠

The file mixes: boot orchestration, runtime-message dispatch, refresh routing, outbound-reply orchestration, send_result reporting, alarm handlers, keepalive port handler. Split into focused files.

**Files:**

- Create: `extension/src/background/dispatch/refresh.ts` — `dispatchRefresh`, `findMonitorTabId`, `findCommentsMonitorTabId`, `sendRefreshTo`.
- Create: `extension/src/background/dispatch/outbound.ts` — `dispatchOutboundReply`, `dispatchOutboundCommentReply`, `reportSendResult`, `waitForWorkerTab`.
- Create: `extension/src/background/dispatch/runtime-handlers.ts` — the `handlers` map from Task 2.5.
- Modify: `extension/src/background/index.ts` becomes a thin entry: boot, alarm router, keepalive port, runtime listener.

- [ ] **Step 1: Move `dispatchRefresh` + helpers to `dispatch/refresh.ts`**

Pass `client.send` and the worker-tab helpers as a `{ ws, workers }` deps object so the module doesn't reach into module-level singletons.

- [ ] **Step 2: Move outbound-reply dispatch + `reportSendResult` to `dispatch/outbound.ts`**

Same deps pattern.

- [ ] **Step 3: Move the handlers map to `dispatch/runtime-handlers.ts`**

- [ ] **Step 4: Trim `index.ts` to ~150 lines**

Target shape: boot, attachClientHandlers, alarm router, keepalive port, runtime listener that delegates to the handler map.

- [ ] **Step 5: Re-verify typecheck + build**

```bash
pnpm -F @personae/extension exec tsc --noEmit
pnpm -F @personae/extension build
```

- [ ] **Step 6: Commit**

```bash
git add extension/src/background/
git commit -m "refactor(background): split index.ts into dispatch modules"
```

---

## Task 3.2: Validate runtime messages instead of `as` casting 🟡

Background reads `msg.payload as Record<string, unknown>` then casts again to `HomeSnapshotMsg`. The cast is a lie — nothing validates the payload shape. Use the existing `@personae/extension-bridge` parsers, or a minimal validator per kind.

**Files:**

- Modify: `extension/src/background/dispatch/runtime-handlers.ts` (post-split)
- Possibly: add small validators in `packages/extension-bridge` if not present

- [ ] **Step 1: Check if `@personae/extension-bridge` exports per-message parsers**

```bash
grep -n "export" packages/extension-bridge/src/messages.ts | head -40
```

- [ ] **Step 2: Replace casts with `parseHomeSnapshot(req.payload)` etc.**

If validation fails, send `{ ok: false, reason: "invalid_payload" }` and log. Don't crash the SW.

- [ ] **Step 3: Commit**

```bash
git add extension/src/background/
git commit -m "fix(background): validate runtime message payloads"
```

---

## Task 3.3: Drop the orphan test files 🟡

`extension/tests/dom-injector.test.ts`, `dom-observer.test.ts`, `selectors.test.ts` reference modules that no longer exist (`../src/content/dom-injector.js` etc.). They're currently dead — typecheck errors but vitest skips them with "cannot find module."

**Files:**

- Delete: `extension/tests/dom-injector.test.ts`, `extension/tests/dom-observer.test.ts`, `extension/tests/selectors.test.ts` (or rewrite to target current modules).

- [ ] **Step 1: Decide: delete or rewrite**

Recommendation: delete. The modules they tested (`dom-injector`, `dom-observer`, `selectors`) were superseded by `thread-scraper`, `inbox-list-scraper`, etc. Rewriting requires new fixture HTML that mirrors current BS selectors.

- [ ] **Step 2: Delete + commit**

```bash
git rm extension/tests/dom-injector.test.ts extension/tests/dom-observer.test.ts extension/tests/selectors.test.ts
git commit -m "chore(tests): drop tests for removed modules"
```

- [ ] **Step 3: (Optional follow-up)**

Track new tests covering current modules as a separate plan. Out of scope for this review.

---

## Task 3.3b: Approval burst can self-evict in-flight worker tabs 🟠

**Severity:** medium. `dispatchOutboundReply` (now in `dispatch/outbound.ts`) calls `ensureWorkerTabs([m.sender_handle])`. If three approvals for three different senders arrive within ~2s, each call may LRU-evict a tab that another dispatch just spawned and is currently waiting on. The polling loop sees `getTabIdForSender(X)` go from "exists" back to `null` mid-wait. Result: spurious `no_worker_tab` failures during operator burst-approvals.

**Files:**

- Modify: `extension/src/background/dispatch/outbound.ts`
- Modify: `extension/src/background/services/worker-tabs.ts` (add a "pin during dispatch" facility)

- [ ] **Step 1: Add a pin/unpin API to worker-tabs**

```ts
const pinned = new Set<string>();
export function pinSender(sender: string): void {
  pinned.add(sender);
}
export function unpinSender(sender: string): void {
  pinned.delete(sender);
}
```

In `evictLruIfNeeded`, skip pinned senders. If every record is pinned and we still need room, log a warning and let the new spawn exceed cap rather than evicting a pinned tab.

```ts
function evictLruIfNeeded(): void {
  while (bySender.size >= MAX_WORKER_TABS) {
    let oldest: WorkerRecord | null = null;
    for (const rec of bySender.values()) {
      if (pinned.has(rec.sender_name)) continue;
      if (oldest === null || rec.lastActivityAt < oldest.lastActivityAt) oldest = rec;
    }
    if (oldest === null) {
      log.warn("worker-tabs: at cap with all pinned — allowing overflow");
      return;
    }
    // ...existing eviction body...
  }
}
```

- [ ] **Step 2: Pin/unpin around dispatchOutboundReply**

```ts
pinSender(m.sender_handle);
try {
  await ensureWorkerTabs([m.sender_handle]);
  // ...existing polling + send body...
} finally {
  unpinSender(m.sender_handle);
}
```

- [ ] **Step 3: Commit**

```bash
git add extension/src/background/dispatch/outbound.ts extension/src/background/services/worker-tabs.ts
git commit -m "fix(outbound): pin worker tab during dispatch to prevent self-eviction"
```

---

## Task 3.4: Worker-tab "ready" signal replaces 1500ms guesses 🟠

`dispatchOutboundReply` does `await new Promise(r => setTimeout(r, 1500))` after the worker tab registers, betting that the editor is mounted. Brittle on slow networks. Replace with an explicit ready ping from the worker.

**Files:**

- Modify: `extension/src/content/thread-scraper.ts` — emit `worker_ready` runtime message after `pollForDetailPane` succeeds.
- Modify: `extension/src/background/dispatch/outbound.ts` — wait for a `worker_ready` from the target tab rather than polling.

- [ ] **Step 1: Emit `worker_ready` from thread-scraper after `detail_ready`**

```ts
log.info("thread-scraper: detail pane ready", { sender_name });
widget?.recordActivity("detail_ready", sender_name);
void chrome.runtime.sendMessage({ kind: "worker_ready", payload: { sender_name } });
```

- [ ] **Step 2: Track readiness in `worker-tabs.ts`**

Add `readyAt: number | null` to `WorkerRecord`. Update on `worker_ready`. Expose `isWorkerReady(sender)`.

- [ ] **Step 3: Replace the 15s+1500ms wait in `dispatchOutboundReply` with a wait on `isWorkerReady`**

Same polling, but the predicate is `getTabIdForSender(sender) !== null && isWorkerReady(sender)`.

- [ ] **Step 4: Commit**

```bash
git add extension/src/content/thread-scraper.ts extension/src/background/
git commit -m "feat(worker-tabs): track ready signal for outbound dispatch"
```

---

## Task 3.5: Replace `setInterval` mount-watchdog with a MutationObserver 🟡

`status-widget.ts:180` polls every 5s to re-append if BS wiped the widget node. A MutationObserver on `document.body` is cheaper and reacts instantly.

**Files:**

- Modify: `extension/src/content/status-widget.ts`

- [ ] **Step 1: Replace setInterval with observer**

```ts
const observer = new MutationObserver(() => {
  if (host !== null && !document.body.contains(host)) {
    log.info("status-widget: re-mounting after SPA wipe");
    build();
  }
});
observer.observe(document.body, { childList: true, subtree: false });
```

- [ ] **Step 2: Commit**

```bash
git add extension/src/content/status-widget.ts
git commit -m "perf(status-widget): observer-based re-mount instead of polling"
```

---

## Task 3.6: Logger level gate 🟡

`logger.ts` unconditionally calls `console.log` for every `log.info` — Chrome devtools fills up fast during a long debugging session. Add a level gate keyed off `chrome.storage.local["personae:log_level"]`.

**Files:**

- Modify: `extension/src/shared/logger.ts`
- Modify: `extension/src/popup/popup.tsx` (optional: expose a select)

- [ ] **Step 1: Read level once at module load + listen for storage changes**

```ts
type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };
let currentLevel: Level = "info";
void chrome.storage?.local.get("personae:log_level").then((o) => {
  const v = o["personae:log_level"];
  if (v === "debug" || v === "info" || v === "warn" || v === "error") currentLevel = v;
});
chrome.storage?.onChanged.addListener((changes, area) => {
  if (area === "local" && changes["personae:log_level"]) {
    const v = changes["personae:log_level"].newValue;
    if (v === "debug" || v === "info" || v === "warn" || v === "error") currentLevel = v;
  }
});

function should(l: Level): boolean {
  return ORDER[l] >= ORDER[currentLevel];
}
```

- [ ] **Step 2: Gate `log.info`/`log.warn` on `should`**

- [ ] **Step 3: (Optional) Popup chip for log level**

- [ ] **Step 4: Commit**

```bash
git add extension/src/shared/logger.ts
git commit -m "feat(logger): runtime log-level gate via chrome.storage"
```

---

# Self-Review

**Spec coverage** — every priority area the user asked about has tasks:

- Correctness bugs: 1.1, 1.2, 1.3, 1.3b, 1.4, 1.5, 1.6, 1.7, 1.7a, 1.7b (10 fixes).
- Architecture/design: 2.1–2.5, 3.1, 3.3b, 3.4.
- Readability: 2.4, 3.3, 3.5, 3.6 (plus implicit cleanup in every dedup task).
- Performance: 3.5 (mount watchdog), 1.5 (overlap guard avoids wasted work), partial in 3.6 (log volume).

**Placeholder scan** — no "TBD"; every step shows actual code or an exact command.

**Type consistency** — `attachClientHandlers`, `bootOnce`, `dispatchRefresh`, `readClaim`, `writeClaim`, `Handler<Req, Resp>`, `pinSender`, `safeSendMessage` are named consistently across tasks.

**Order matters**

- Task 1.7a (HMAC verify) is severity 🔴 and small — do early.
- Task 1.7b (reconcile self-eviction) depends only on `worker-tabs.ts` — independent.
- Task 1.2 (`rebind_secret`) and Task 1.3 (`bootOnce`) both modify `background/index.ts` — do 1.2 first, then 1.3 (smaller diff). Task 1.3b (reconnect cancellation) only touches `ws-client.ts` — independent.
- Tasks 2.5 and 3.1 both touch runtime-message dispatch; do 2.5 first (rewrite in place), then 3.1 (move to its own file).
- Task 3.3b (pin worker tab) depends on the Phase 3.1 split for `dispatch/outbound.ts` — if you'd rather do it earlier, apply the same patch inline in `background/index.ts`.
- Task 3.4 builds on the worker-tab record shape; do it after Phase 2 lands.

**Severity-ordered execution recommendation**

Start with the 🔴 cluster in this order (each is small + independent and immediately observable):

1. **Task 1.1** — tab-supervisor worker-tab exclusion (prevents accidental reloads / missing monitor)
2. **Task 1.7a** — HMAC verify symmetry (prevents latent auth_failed kicks)
3. **Task 1.7b** — reconcile self-eviction cap (prevents boot-time tab churn)
4. **Task 1.2** — rebind_secret service-wiring drift
5. **Task 1.3** — bootOnce guard
6. **Task 1.4** — WS send queue
7. **Task 1.5** — scraper tick overlap
8. **Task 1.6** — ActivityKind union
9. **Task 1.7** — direction inheritance types

Then Phase 2 (helpers + dedup), then Phase 3 (architecture).
