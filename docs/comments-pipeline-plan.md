<!-- docs/comments-pipeline-plan.md -->
<!-- Architecture plan + open decisions for the Instagram comments pipeline (crawler → scrape → 5-candidate → operator approval → reply). Mirrors the DM approvals flow with post-level grounding. -->

# Instagram Comments Pipeline — Plan

> Status: design locked 2026-05-14. P1 ready to start. The four key decisions are in section 11.

## 1. Why this exists

The DM pipeline handles 1:1 messages, but the **comments under our posts/reels** are where most of the parasocial volume lives. They need the same 5-candidate + operator-approval treatment with one extra layer: every reply must be grounded on the **post being commented on** (caption, what we said in the post, operator-written intent for that post).

End state:

```
Every 30 min:
  monitor tab opens IG comments inbox → scrapes post list
  for each post we haven't recently scraped:
    worker tab opens that post → scrapes ALL comments + post metadata
    new comments → 5 candidate replies staged per comment
    operator opens /posts → expands a post → picks a reply per comment
    extension types into the post's "Add a comment…" box → submits
```

## 2. UX surfaces (new pages)

### `/posts` (new sidebar entry)

Grid or list of all known posts, each card shows:

- thumbnail (post media or first frame for reels)
- caption preview (first ~60 chars)
- ❤️ likes count
- 💬 comments count
- ⏳ pending replies count (badge)
- ✅ replied count
- posted_at (relative)
- ➡️ click → post detail page

Filter chips: `All` / `Has pending replies` / `Unreplied` / `Sponsored` (operator-tagged).

### `/posts/:post_id` (post detail)

Two columns:

**Left: post itself** — full media (video / image / carousel), caption, like+comment counts, posted_at, "Open on Instagram" link, **operator context.md editor** (textarea — operator writes "this is sponsored for Brand X / don't reply with anything that could be read as endorsement", "this post is about my breakup / treat with gravity").

**Right: comments list** — chronological, grouped:

```
📥 Pending reply (12)
  ▸ @paulsilva1266 · 2d · "Gorgeous 😍😍😍" · [Generate suggestions] [Dismiss]
  ▾ @timo2933 · 2d · "I'll be waiting"
      [5 candidate cards visible — same layout as DMs]
      [Send this] [Send this] ...
  ...
✅ Replied (4)
  ▸ @kym carruthers · 3d · "..." → "thanks 🥲" (warm lens)
🚫 Dismissed (1)
```

Each comment row shows commenter avatar + handle + text + relative timestamp + likes-on-comment. Clicking it expands the candidate strip.

### Approvals page (existing) — adds a tab/filter

Sidebar approvals badge already counts everything. The approvals page gets two filter chips at top: `DMs (N)` / `Comments (N)`. Comments use the same `ApprovalRow` shape with `kind: "comment_reply"` and extra fields (`post_id`, `comment_id`).

## 3. Data model

### Storage layout

```
avatars/<avatar>/platforms/instagram/posts/
  <post_id>/
    metadata.json         # caption, counts, posted_at, media_url, post_url
    context.md            # OPERATOR-AUTHORED context for this post
    comments.jsonl        # append-only log of every scraped comment
    state.json            # last_scraped_at, next_scrape_at, scrape_pass_count
    learned.md            # auto-learned rules SPECIFIC to this post (e.g.
                          #   "people commenting on this post mostly want X")
```

`post_id` = stable identifier we hash from (media*url + posted_at) if Meta doesn't expose one to the scraper. Tentative key: `post*<base32(sha256(media_url+posted_at))[:12]>`.

### `metadata.json`

```jsonc
{
  "schema_version": 1,
  "post_id": "post_abc123def456",
  "platform": "instagram",
  "post_url": "https://...",
  "media_url": "https://...",
  "media_type": "reel", // reel | photo | carousel | video
  "thumbnail_url": "https://...",
  "caption": "Dancing like I've already won the night 🍒",
  "likes_count": 220,
  "comments_count": 35,
  "posted_at_text": "9 May",
  "posted_at_iso": "2026-05-09T17:44:00Z",
  "first_scraped_at": "...",
  "last_scraped_at": "...",
}
```

### `comments.jsonl` row

```jsonc
{
  "comment_id": "cmt_<hash>",         // hash of (handle + utime + text snippet)
  "post_id": "post_abc...",
  "commenter_handle": "paulsilva1266",
  "commenter_display": "paulsilva1266",  // IG often = handle
  "commenter_avatar_url": "https://...",
  "person_id": "prs_xxxxx" | null,    // resolved if fan exists; commenters
                                       // ARE fans — we create person records
                                       // the same way DM senders do
  "text": "Gorgeous 😍😍😍",
  "utime": 1778498910,
  "ts_relative": "2d",
  "likes_count": 0,                    // "1 like" → 1, missing → 0
  "first_scraped_at": "...",
  "last_seen_at": "..."
}
```

### `context.md` (operator-authored)

```markdown
# Post context

## What this post is about

Dance reel filmed at home — playful, suggestive but not explicit.

## Reply intent

Engage warmly, mirror the energy. OK to flirt back lightly. NEVER:

- imply meet-ups
- reference my location
- accept compliments with false modesty

## Approved compliment responses

"thank you 🥲" / "you're sweet" / "stop ily"
```

Loaded into the **comment reply prompt** alongside the global persona+voice+research.

## 3b. SQLite tables (the queryable index)

Files are the human-editable source of truth (operator can `vi context.md`). SQLite is the queryable index over those files — same split we already use for `identity_index` / `fan_index`. Tables live in the existing `~/.personae/db.sqlite`:

```sql
-- One row per Instagram post we've ever scraped.
CREATE TABLE post_index (
  post_id TEXT PRIMARY KEY,
  avatar_id TEXT NOT NULL,
  platform TEXT NOT NULL,          -- "instagram"
  post_url TEXT,                    -- canonical URL on instagram.com
  media_url TEXT,
  media_type TEXT,                  -- reel | photo | carousel | video
  caption TEXT,
  posted_at_iso TEXT,
  posted_at_utime INTEGER,
  first_scraped_at TEXT,
  last_scraped_at TEXT,
  likes_count INTEGER,              -- latest snapshot
  comments_count INTEGER,           -- latest snapshot
  replied_count INTEGER DEFAULT 0,   -- how many comments we've answered
  dismissed_count INTEGER DEFAULT 0,
  pending_count INTEGER DEFAULT 0,
  has_operator_context INTEGER DEFAULT 0,  -- 1 if context.md non-empty
  is_sponsored INTEGER DEFAULT 0,
  sponsor_brand TEXT,
  archived INTEGER DEFAULT 0
);

-- Time-series of post stats for insights / engagement trends.
CREATE TABLE post_stats_history (
  post_id TEXT NOT NULL,
  scraped_at TEXT NOT NULL,
  likes_count INTEGER,
  comments_count INTEGER,
  PRIMARY KEY (post_id, scraped_at)
);

-- One row per comment we've ever seen. Lets us answer "how many comments
-- has this fan left across all posts" without walking every comments.jsonl.
CREATE TABLE comment_index (
  comment_id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  avatar_id TEXT NOT NULL,
  person_id TEXT,                   -- nullable until resolveIdentity links
  commenter_handle TEXT NOT NULL,
  utime INTEGER NOT NULL,
  text_preview TEXT,                -- first 200 chars for grep
  likes_count INTEGER DEFAULT 0,
  status TEXT NOT NULL,             -- pending | replied | dismissed | skipped
  first_seen_at TEXT,
  last_seen_at TEXT,
  replied_at TEXT,
  approval_id TEXT                  -- FK to approvals.jsonl row
);

-- Per-post rules (tone overrides, skip patterns, etc) — separate from
-- the avatar-level pending_rules.md flow. Operator-edited via the post
-- detail page UI; also writable by the rule-proposer when it identifies
-- a post-scoped pattern.
CREATE TABLE post_rules (
  rule_id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  scope TEXT NOT NULL,              -- skip_pattern | tone_override | reply_intent
  rule_text TEXT NOT NULL,
  source TEXT NOT NULL,             -- operator | auto_proposed | imported_from_avatar
  confidence TEXT,                  -- only set when source=auto_proposed
  status TEXT NOT NULL,             -- active | rejected | superseded
  created_at TEXT NOT NULL
);

-- Indexes
CREATE INDEX idx_comment_post ON comment_index(post_id);
CREATE INDEX idx_comment_person ON comment_index(person_id);
CREATE INDEX idx_comment_status ON comment_index(avatar_id, status);
CREATE INDEX idx_post_avatar ON post_index(avatar_id, last_scraped_at DESC);
```

### What the DB unlocks

- `/posts` listing **without** reading every `metadata.json` from disk (one query)
- `/posts/:id` sidebar shows "top commenters on this post" by joining `comment_index` + `fan_index`
- **Engagement chart on each post**: `SELECT scraped_at, likes_count, comments_count FROM post_stats_history WHERE post_id=? ORDER BY scraped_at` → renders as a sparkline showing post going viral or fading
- **`/insights`** new route (P7): cross-post stats — "comments answered today", "average reply latency", "top 10 fans by comment volume", "posts with most unread comments"
- **Auto-skip evaluation at scrape time**: scraper consults `post_rules` (cached) before deciding whether to enqueue a comment for candidate generation

### Files ↔ DB sync rules

| Action                      | File                                            | DB                                                                          |
| --------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------- |
| New post scraped            | write `metadata.json`                           | insert into `post_index`                                                    |
| New comment scraped         | append to `comments.jsonl`                      | insert into `comment_index`                                                 |
| Stats refreshed             | rewrite `metadata.json`                         | insert row in `post_stats_history`, update latest counts on `post_index`    |
| Operator edits `context.md` | write file                                      | flip `has_operator_context=1`                                               |
| Approval picked             | append to `comments.jsonl` (operator reply row) | update `comment_index.status=replied`, increment `post_index.replied_count` |
| Operator adds rule          | (none — rule lives in DB)                       | insert into `post_rules`                                                    |

DB is rebuildable from files via a `pnpm reindex-posts` command for disaster recovery — files always win.

## 4. Crawler design

### Tabs

- **Comments monitor tab** — opens `business.facebook.com/latest/inbox/instagram?asset_id=…` every 30 min (background alarm). Scrapes the **post list** on the left rail. Identical lifecycle to the DM inbox monitor — single persistent tab, never closes.
- **Per-post worker tab** — ephemeral. For each post that needs scraping, opens the post-detail URL (or clicks the row in the existing monitor tab — TBD, see open decision 1). Scrapes comments, posts results to WS, closes after 60-90s idle (same LRU pattern as DM workers, max ~5 concurrent).

### Scrape pass cadence

| Trigger                            | What                                                                                                        |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Boot / pair**                    | Open monitor tab, scrape post list once                                                                     |
| **Every 30 min**                   | Re-scrape post list, diff against last pass, identify (a) new posts, (b) posts where comments_count changed |
| **Per new/changed post**           | Spawn worker tab → full comment scrape → close                                                              |
| **Operator "Refresh post" button** | Bypasses 30min — scrape one post on demand                                                                  |

### Selectors (DOM hints, from the operator's paste)

**Post list rail** (each row):

- Container: `div._at41._8gcz._a6a4._5_n1` (looks like Meta's old `_a6a4` legacy class — fragile, watch for breakage)
- Title (caption or "Instagram video"): `.x12nagc` inside `.x78zum5.x1q0g3np.x2lwn1j`
- Commenter preview: `._at42 ._4ik4 ._4ik5 span span` — "Jimy Carlos, Mark Marbley and 29 others commented"
- Timestamp: `abbr.timestamp[data-utime]`
- Thumbnail: `img.img` in the avatar bubble

**Post detail header**:

- Pagelet: `[data-pagelet="BizInboxDetailViewHeaderSectionWrapper"]`
- Heading: `[role="heading"][aria-level="3"]` (e.g., "Instagram video")
- Likes + comments summary: `.fsm.fwn.fcg` — "223 likes · 35 comments · 9 May"
- Media: `[data-pagelet="BizP13NInboxIGPostDetailView"] video` or `img`

**Comment row**:

- Pagelet: `[data-pagelet="BizP13NInboxIGPostDetailView"]`
- Commenter handle: `a[href="#"] span.xt0b8zv` (innermost span with handle text)
- Comment text: parent `span.x1nxh6w3.x78zum5.x6s0dn4.x13faqbe` (sibling of the handle link's container)
- Timestamp: `abbr.livetimestamp[data-utime]`
- Likes count: `div.x1ys307a` text "N like" / "N likes"
- Avatar: `img.img` inside `.x10cdfl8`

**"View more comments" button**: `button` with text starting with `"View more comments ("` — clicked once before scraping if present.

**Reply composer** at the post detail bottom:

- `textarea[placeholder="Add a comment…"]`
- Submit: the disabled `div role="button"` with `_45df` class — enabled after typing

## 5. Reply pipeline (mirrors DM approvals)

```
comment scraped (last_seen_at updated)
        │
        ▼
no pending approval + auto_reply_comments=off
        ▼
generateCandidates({
  avatarName,
  personId? (commenter if resolved),
  contextOverride: {
    post_context_md,   ← NEW: post's context.md
    post_caption,
    post_likes,
    comment_text,
    comment_likes,
    recent_other_comments_on_post (last 5 for thread coherence)
  }
}) → 5 ReplyCandidate[]
        │
        ▼
enqueueApproval({
  kind: "comment_reply",     ← NEW
  platform: "instagram",
  person_id,
  post_id,                    ← NEW
  comment_id,                 ← NEW
  candidates
})
        │
        ▼
operator picks in /approvals OR /posts/:post_id
        │
        ▼
POST /approvals/:id/pick
        ├─ for each picked message (burst-aware):
        │   - append to comments.jsonl as a reply row (our outgoing reply)
        │   - WS outbound_comment_reply { post_id, comment_id, text, messages? }
        └─ append LearningEvent (kind="approvals_pick") + rule-proposer
        │
        ▼
extension worker tab (post detail open):
  - cross-thread guard: verify post detail header matches expected post_id
  - find the comment row by comment_id (DOM marker we set during scrape)
  - click that row's "Reply" link to anchor the @-mention
  - type into composer textarea, click Submit
  - for bursts: 1.2-2.8s jittered delay between fragments
        │
        ▼
send_result back → server marks approval status=sent
```

## 6. Per-post operator controls

Analogous to per-fan `controls.json`. New file: `posts/<post_id>/controls.json`:

```jsonc
{
  "tone_override": "default | warm | flirty | …", // overrides avatar default JUST for this post's replies
  "length_pref": "terse | normal | generous",
  "ignore_emoji_only": true, // skip replying to "❤️❤️❤️"-only
  "ignore_pure_compliments": false, // skip "you're beautiful" type comments
  "max_replies_per_session": 10, // safety cap so we don't blast the post
  "reply_only_if_question": false, // skip declaratives
  "include_post_caption_in_prompt": true,
  "custom_instructions": "Be especially warm. This is the post my brother died in the comments of.",
}
```

Surfaced as a panel on `/posts/:post_id` next to context.md.

## 7. Rules & learning (reuse existing)

Operator picks on comment replies feed the **same** `learnings.jsonl` and `rule-proposer` we already have. Picks distinguish DM vs comment via `kind` so the proposer can write **scope-aware** rules:

- `avatar_voice` and `avatar_persona` rules apply globally (DMs + comments)
- New scope `post_learned` for rules specific to **one post** (lives in `posts/<post_id>/learned.md`)
- New scope `comment_pattern` for rules like "never reply to single-emoji comments" (avatar-wide but only fires on comments)

## 8. Auto-skip rules

Real-world: most fan comments are emoji-only or short compliments. Replying to every one is noisy and inhuman. Default skip-list:

| Pattern                                           | Skip?                  | Why                                     |
| ------------------------------------------------- | ---------------------- | --------------------------------------- |
| Emoji-only (no text chars)                        | yes                    | reply with a like instead (future)      |
| Exactly "❤️" / "🔥" / "😍" repeated               | yes                    | same                                    |
| < 3 chars excluding emoji                         | yes                    | "Hi" "yo" — not worth a candidate batch |
| Contains spam keywords (link, promo, follow-back) | yes + flag             | future spam classifier                  |
| Operator-added regex blocklist per post           | yes                    | per-post override                       |
| Everything else                                   | **stage 5 candidates** | normal flow                             |

Operator can override skip with an "Always reply" toggle per post or globally.

## 9. Dashboard sidebar

```
Life
  Home / Timeline / Memory / Family
Output
  Content / Playground / Rules
Comms
  Inbox       ← DMs
  Posts       ← NEW: comments per post
  Approvals   ← DMs + comments, filterable
Platforms
  Connections
```

## 10. Build phases

Staged so each commit is testable + shippable.

| Phase  | Scope                                                                                                                                       | Risk   | Value                             |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------- |
| **P1** | Crawler: monitor tab + post list scrape → `posts/<id>/metadata.json` only. New `/posts` page lists posts. NO comment scraping yet.          | low    | see post list in dashboard        |
| **P2** | Worker tab per post → comment scraping → `comments.jsonl`. Post detail page shows comments. NO replies yet.                                 | medium | see all comments organised        |
| **P3** | Per-post `context.md` editor + auto-skip rules.                                                                                             | low    | operator can ground replies       |
| **P4** | Candidate generation per comment (reuse generateCandidates with post context injected) + approvals queue support for `kind: comment_reply`. | medium | training loop active for comments |
| **P5** | Extension reply sender — type into post composer + submit. Cross-post guard.                                                                | high   | actual replies go live            |
| **P6** | Approvals UI filtering DMs vs Comments + post-context panel in approvals.                                                                   | low    | polish                            |
| **P7** | Stats / counts in sidebar badges. Auto-skip configurability.                                                                                | low    | quality of life                   |

## 11. Decisions — LOCKED 2026-05-14

### ✅ Decision 1: Worker tab strategy — Batches of 5

Open 5 post tabs in parallel, scrape them, close all 5, then open the next 5. Faster than pure sequential (we use Chrome's parallelism) but doesn't hammer Chrome with N simultaneous tabs.

Concrete behaviour:

- Process posts in FIFO order from the "needs scrape" queue
- Open a batch of up to 5 worker tabs concurrently
- Each worker tab self-terminates after pushing its `comments_snapshot` WS message OR after a 60s safety timeout
- Wait for all 5 to close before opening the next batch
- Concurrent worker tab count ≤ 5 at any time

### ✅ Decision 2: comment_id — Hash(handle + utime + text[:60])

```
comment_id = "cmt_" + base32(sha256(`${handle}|${utime}|${text.slice(0,60)}`))[:16]
```

Edited comments get a new id (orphan old row → ages out via "not seen in last N scrapes" → status=stale). Acceptable trade-off for simplicity.

### ✅ Decision 3: Auto-skip — Per-post toggle, no global default

Every comment stages candidates by default. Operator visits `/posts/:id` → flips toggles in the per-post controls panel:

- `skip_emoji_only` (default off)
- `skip_short_comments` (default off; threshold in chars)
- `skip_pure_compliments` (default off; classifier list)
- `skip_regex` (free-form regex list, operator-authored)

When ANY toggle would skip a comment, the candidate generation is bypassed AND the row is logged with `status: "skipped"` so the operator can audit and reverse.

### ✅ Decision 4: First phase — P1 only

Smallest testable slice. After P1:

- 30min crawler runs
- `/posts` route lists posts with thumbnails + likes + comments_count + posted_at
- `post_index` table + `metadata.json` files populated
- **NO comment scraping yet, NO replies**

Confirms BS DOM is parseable and the new sidebar entry works before we widen scope.

### Open going forward (not blocking P1)

- **Replying granularity** — defaulting to "one reply per comment" with optional burst (like DMs). Revisit at P4 if anything changes.

---

## 12. Out of scope (future)

- Liking comments without replying (1-tap heart). Cleaner than emoji replies for low-effort engagement. Add in P8.
- Pinning / hiding / deleting comments via the kebab menu.
- Cross-platform: FB comments (same Meta inbox path, similar DOM but enough delta to warrant its own pass).
- Stories comments (different DOM, different lifecycle).
- DM-from-comment (one-click "this commenter deserves a DM not a reply" → spawns DM approval).
