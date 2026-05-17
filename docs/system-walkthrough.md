<!-- docs/system-walkthrough.md -->
<!-- End-to-end system walkthrough in Q&A format. -->

# Personae — System Walkthrough (Q&A)

Running record of "how the system actually works" conversations. Each part is a
chunk of the end-to-end flow; sub-questions captured under each part.

---

## Part 1 — Boot, pairing, and the three main tabs

### Overview

Two concerns: getting the extension talking to the server, and making sure the
three Business Suite tabs that produce all our data are always open and fresh.

**Boot sequence (service worker startup):**

1. SW wakes up (install / browser restart / event fires).
2. `extension/src/background/index.ts` reads the paired secret from
   `chrome.storage.local`. No secret → status = `disconnected`; popup shows
   "paste 64-hex secret" UI.
3. With a secret, the WS client dials `ws://localhost:7878/extension/ws`. Each
   frame is HMAC-SHA256 enveloped against the secret.
4. On the connect→open transition we kick off independent supervisors:
   - `startTabSupervisor()` — main-tabs ensure + reload alarms
   - `startReaperAlarm()` — worker-tab respawn sweep
   - `startIdleAlarm()` — worker-tab idle close
   - `startTabValidator()` — periodic chat validator
   - `reconcileFromStorage()` — re-hydrate worker tabs from a prior SW lifetime

**Pairing (one-time):**

- User runs `personae extension:pair`. Server emits a 64-hex secret.
- User pastes it into the popup → `setSecret()` → `rebind_secret` runtime msg
  to SW → WS reconnects with the new MAC key.
- Popup polls `get_state` every 500ms to show
  `disconnected / connecting / connected / auth_failed`.

**Main-tabs supervisor (`extension/src/background/services/tab-supervisor.ts`):**
Three target URLs — home, `/inbox/all`, `/inbox/instagram` (comments, excluding
`instagram_direct`). Two alarms, both fire every 60s:

1. **ENSURE alarm** — for each target, `chrome.tabs.query` BS URLs, filter by
   pathname prefix, `chrome.tabs.create` if none match. Close one manually, it
   comes back within a minute. Survives SW restarts because Chrome persists the
   alarm itself.

2. **RELOAD-CHECK alarm** — fires every 60s, reads two storage keys on each
   fire:
   - `personae:main_tab_reload_minutes` (default 10; popup chips
     Off/5/10/15/30/60)
   - `personae:main_tabs_last_reload_at` (epoch ms)

   If interval is 0 → skip. If `now - last < interval*60_000` → skip. Otherwise
   reload all three and stamp `last_reload_at`. Reading from storage on each
   fire (instead of caching) means popup changes take effect on the next
   minute without an SW restart.

**Why we reload periodically:** Business Suite is a long-lived SPA. Lexical
editor state, GraphQL caches, our injected MutationObservers — all decay over
hours. A full reload is the cheapest "fix everything" hammer.

**Popup interactions:**

- `Ensure open` → `ensure_main_tabs_now` runtime msg → `ensureMainTabs()`
- `Reload now` → `reload_main_tabs_now` → `reloadMainTabsNow()` reloads +
  stamps `last_reload_at`
- Interval chip → `set_reload_interval` writes the storage key

---

### Q1: Why HMAC at all? How does it work? What's expiring?

**Why.** The WS bridge is loopback. On a shared dev machine, any local process
can connect to `ws://localhost:7878` — random Electron apps, malicious
extensions, a curl. TLS doesn't help on localhost. So we use a shared 64-hex
secret + HMAC-SHA256 on every frame. The secret is exchanged once during
pairing and never put back on the wire.

**The envelope** (`packages/extension-bridge/src/auth.ts:18`):

```js
{ seq: 42, payload: { type: "outbound_reply", ... }, sig: "<64-hex hmac>" }
```

`sig = HMAC-SHA256(secret, JSON.stringify({ seq, payload }))`

**Verify path** (`auth.ts:26`):

1. Recompute `expected` over the **as-received** payload object — preserves
   client's key order. Re-serializing after Zod parse would reorder keys and
   break the MAC.
2. Constant-time compare via `timingSafeEqual`.
3. Only after MAC passes, run Zod parse for type safety.

**Nothing expires.** No timestamps, no nonces, no replay protection. `seq` is
a monotonic counter per direction for ordering/logging, not freshness.
`auth_failed` only means: the secret the extension has doesn't match the
secret the server has. Causes: user re-paired, paste error, stale build. Fix
is always re-pair.

**Threat-model gap we accept:** anyone who can already write to localhost can
replay captured frames. We accept this because trust boundary is "anything
running as the user on this laptop is trusted." If we ever expose the bridge
over a real network, we'd need timestamps + nonce window + TLS.

### Q2: Can a Chrome extension have multiple service workers?

No. Chrome MV3 = exactly **one** SW per extension, ever. Key consequences:

- The SW is **ephemeral** — Chrome shuts it down after ~30s idle and
  resurrects on the next event (alarm, runtime message, WS frame, tab event).
  That's why we lean on `chrome.storage.local` + `chrome.alarms` for anything
  that must survive a sleep.
- WS connections, `setInterval`, in-memory `Map`s — all dropped when SW dies.
  WS auto-reconnects on revive; maps re-hydrate via `reconcileFromStorage()`.
- Two browser profiles = two installs = two SWs, but each is independent.
- Two browser windows in the same profile share **one** SW.
- Popup, content scripts, devtools — separate JS contexts, not "another SW".
  They talk to the SW via `chrome.runtime.sendMessage`.

**Single most important MV3 fact for reasoning about our code:** assume the SW
can vanish between any two lines and come back without warning. Every alarm
handler and every `onMessage` listener has to work from cold.

### Q3: After pairing, what's the very first thing the extension does on connect?

Walk through in order:

1. **WS dial.** `WsClient.start()` opens `ws://localhost:7878/extension/ws`.
   No HTTP auth header — auth happens per-frame via HMAC.

2. **`ws.onopen` fires.** Two things happen _immediately and synchronously_
   (`extension/src/background/ws-client.ts:75-79`):
   - State transitions to `connected` (popup dot turns green).
   - The very first frame is sent:
     ```js
     { type: "hello", client_id: "extension", version: "0.0.1" }
     ```
     wrapped in the HMAC envelope.

3. **Server gates everything on hello first**
   (`apps/server/src/ws/extension-bridge.ts:47, 76`). The server tracks a
   `helloed` boolean per socket. If any message other than `hello` arrives
   first, it closes the socket with code `4001 "hello required"`. So even with
   a valid HMAC, you can't skip the handshake — keeps the protocol pinned.

4. **Server marks `helloed = true`** and now treats this socket as the live
   extension. Outbound queues (refresh requests, approval picks, comment
   replies) start flushing into it.

5. **On the extension side, the same `connected` transition triggers the
   supervisor bootstrap** in `background/index.ts:208-218`. Order:
   1. `ensureMainTabs()` — open home/inbox/comments if not already there.
   2. `startTabSupervisor()` — register 60s ensure + reload-check alarms.
   3. `startIdleAlarm()` — register worker-tab idle-close alarm.
   4. `startTabValidator()` — register chat-validation alarm.
   5. `startReaperAlarm()` — register worker-tab respawn sweep alarm.
   6. `reconcileFromStorage()` — read persisted intended worker-tab set,
      re-attach to any matching open BS tabs (matched by
      `#personae-claim=<sender>` URL hash), and spawn workers for any
      intended sender without a live tab.

**Subtle nuance.** The state flips to `connected` the moment the TCP/WS
handshake completes, _before_ the server has acknowledged `hello`. So the
supervisors start running optimistically. If hello later fails (bad MAC,
schema mismatch), the server closes with 4001 and the extension bounces to
`disconnected` — but the alarms keep ticking, since they don't depend on WS
state. The supervisor "keep three tabs alive" job works even when the WS is
down.

**Why this design.** The alarms are the durable backbone; the WS is the
fast-path event channel. If the server is offline, the extension still keeps
BS tabs fresh; when the server comes back, scraped data is ready to flow.

---
