// apps/server/src/index.ts
// Hono entry — binds localhost:<port> based on config.

import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { initDb } from "./db.js";
import { readConfig } from "./config.js";
import { health } from "./routes/health.js";
import { config as configRoute } from "./routes/config.js";
import { avatars } from "./routes/avatars.js";
import { generate } from "./routes/generate.js";
import { events } from "./routes/events.js";
import { memory } from "./routes/memory.js";
import { state } from "./routes/state.js";
import { assets } from "./routes/assets.js";
import { avatarPosts, allPosts } from "./routes/posts.js";
import { fans as fansRoute } from "./routes/fans.js";
import { inbox as inboxRoute, mountInboxRefresh } from "./routes/inbox.js";
import { home as homeRoute } from "./routes/home.js";
import { playground as playgroundRoute } from "./routes/playground.js";
import { rules as rulesRoute } from "./routes/rules.js";
import { makeApprovalsRoute } from "./routes/approvals.js";
import { postsList as postsListRoute } from "./routes/posts-list.js";
import { mountExtensionPairing, mountExtensionStatus } from "./routes/extension-pairing.js";
import { mountDmSend } from "./routes/dm-send.js";
import { ExtensionBridge } from "./ws/extension-bridge.js";
import { OutboundQueue } from "./ws/outbound-queue.js";
import {
  appendMessage,
  appendThreadMessages,
  computeCommentId,
  countMessages,
  createPerson,
  enqueueApproval,
  extensionSecretPath,
  getIdentityDb,
  hasPendingForHandle,
  readProfile,
  resolveIdentity,
  upsertComments,
  upsertPost,
  upsertProfile,
  writeHomeSnapshot,
  writeInboxList,
  writeInboxSnapshot,
} from "@personae/persona";
import type { Platform } from "@personae/types";
import { processInboundDM } from "./ig-handler.js";
import { generateReply } from "./claude-replier.js";
import { generateCandidates } from "./candidate-replier.js";
import { extractFacts, refreshContext } from "./fan-summarizer.js";
import { info, warn } from "./log.js";

// Debounce state for fan AI auto-refresh. Keyed by person_id.
const lastSummarizedAt = new Map<string, { ts: number; lastCount: number }>();
const REFRESH_MIN_NEW_MSGS = 5;
const REFRESH_MIN_GAP_MS = 10 * 60 * 1000;

async function main(): Promise<void> {
  await initDb();
  const cfg = await readConfig();
  const port = cfg.preferences.backend_port;

  const app = new Hono();

  mountExtensionPairing(app);

  const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });
  const outboundQueue = new OutboundQueue();

  const paired = cfg.extension?.paired_avatar;
  let bridge: ExtensionBridge | null = null;

  if (paired && existsSync(extensionSecretPath())) {
    const secret = (await readFile(extensionSecretPath(), "utf8")).trim();
    const autoReply = cfg.extension?.auto_reply === true;
    bridge = new ExtensionBridge({
      secret,
      pairedAvatar: paired,
      queue: outboundQueue,
      onInbound: (m) => {
        void processInboundDM(paired, m, {
          autoReply,
          replier: generateReply,
          pushOutbound: (out) => {
            if (bridge) bridge.pushOutbound(out);
            else outboundQueue.enqueue(paired, out);
          },
          candidatesFor: async (avatar, personId) => {
            const out = await generateCandidates({
              avatarName: avatar,
              ...(personId !== null ? { personId } : {}),
            });
            return out;
          },
        }).catch((err) =>
          warn("ig.handler.failed", { handle: m.sender_handle, platform: m.platform, err: String(err) }),
        );
      },
      onInboxSnapshot: (m) => {
        void writeInboxSnapshot(paired, m.platform, m.threads).catch((err) =>
          warn("inbox_snapshot.write_failed", { platform: m.platform, err: String(err) }),
        );
      },
      onHomeSnapshot: (m) => {
        const { type: _type, ...body } = m;
        void writeHomeSnapshot(paired, m.platform, body).catch((err) =>
          warn("home_snapshot.write_failed", { platform: m.platform, err: String(err) }),
        );
      },
      onInboxList: (m) => {
        const platform = m.platform as Platform;
        void (async () => {
          try {
            await writeInboxList(paired, m.platform, m.threads);
          } catch (err) {
            warn("inbox_list.write_failed", { platform: m.platform, err: String(err) });
          }
          // Fan pipeline: ensure a person record exists for every sender in the
          // snapshot. createPerson is a no-op when (platform, handle) already
          // resolves, so this is safe to call on every inbox refresh.
          for (const row of m.threads) {
            try {
              let personId = await resolveIdentity(paired, platform, row.thread_key);
              if (personId === null) {
                personId = await createPerson(paired, platform, row.thread_key);
                info("fan.created", { platform, handle: row.thread_key, person_id: personId });
              }
              await upsertProfile(paired, personId, {
                display_name: row.sender_name,
                ...(row.avatar_url !== undefined ? { avatar_url: row.avatar_url } : {}),
                last_seen_ts: row.last_activity_ts,
                last_preview: row.snippet,
              });
            } catch (err) {
              warn("fan.create_failed", {
                platform,
                handle: row.thread_key,
                err: String(err),
              });
            }
          }
        })();
      },
      onThreadMessages: (m) => {
        const platform = m.platform as Platform;
        void (async () => {
          try {
            await appendThreadMessages(
              paired,
              m.platform,
              m.thread_key,
              m.participant_name,
              m.participant_avatar_url,
              m.messages,
              { replace: m.replace === true },
            );
          } catch (err) {
            warn("thread_messages.append_failed", { thread_key: m.thread_key, err: String(err) });
          }
          // Fan pipeline: ensure a person record exists for this sender, mirror
          // every scraped bubble into the canonical platforms/<p>/<h>/chat.jsonl
          // (appendMessage dedups on message_id), then upsert profile with an
          // accurate msg_count read back from the chat file.
          try {
            let personId = await resolveIdentity(paired, platform, m.thread_key);
            if (personId === null) {
              personId = await createPerson(paired, platform, m.thread_key);
              info("fan.created", { platform, handle: m.thread_key, person_id: personId });
            }
            // Scraper only has section-level ts_label like "15:38" — not an
            // ISO timestamp. Use scrape time (now) as the best signal we have
            // for ordering; per-bubble fidelity will improve when the scraper
            // resolves precise timestamps.
            const scrapeTs = new Date().toISOString();
            for (const msg of m.messages) {
              await appendMessage(paired, platform, m.thread_key, {
                ts: scrapeTs,
                dir: msg.dir,
                text: msg.text,
                message_id: msg.message_id,
                ...(msg.image_url !== undefined ? { image_url: msg.image_url } : {}),
              });
            }
            const accurateCount = await countMessages(paired, platform, m.thread_key);
            const last = m.messages.at(-1);
            const existingProfile = await readProfile(paired, personId);
            const lastPreview = last?.text ?? existingProfile?.last_preview;
            await upsertProfile(paired, personId, {
              display_name: m.participant_name,
              ...(m.participant_avatar_url !== undefined ? { avatar_url: m.participant_avatar_url } : {}),
              last_seen_ts: scrapeTs,
              msg_count: accurateCount,
              ...(lastPreview !== undefined ? { last_preview: lastPreview } : {}),
            });

            // Debounced AI refresh — extract facts + regenerate context.md when
            // either ≥5 new messages have arrived since last run, or 10min have
            // passed AND at least one new message was logged. Both jobs spawn
            // their own claude CLI processes so we fire them in parallel.
            const since = lastSummarizedAt.get(personId);
            const now = Date.now();
            const shouldRefresh =
              since === undefined ||
              accurateCount - since.lastCount >= REFRESH_MIN_NEW_MSGS ||
              (now - since.ts > REFRESH_MIN_GAP_MS && accurateCount > since.lastCount);
            if (shouldRefresh) {
              lastSummarizedAt.set(personId, { ts: now, lastCount: accurateCount });
              void Promise.all([
                extractFacts(paired, personId).catch((e) =>
                  warn("facts.extract_failed", { person_id: personId, err: String(e) }),
                ),
                refreshContext(paired, personId).catch((e) =>
                  warn("context.refresh_failed", { person_id: personId, err: String(e) }),
                ),
              ]);
            }

            // Reactive approval enqueue — when the scraped tail ends with a
            // message FROM them (last.dir === "in") AND no pending approval
            // already exists for this (platform, handle), generate 5
            // candidates and stage them. Fire-and-forget; surface failures
            // as warn-only so a slow claude call doesn't back-pressure the
            // scrape loop.
            const lastBubble = m.messages.at(-1);
            const autoReply = cfg.extension?.auto_reply === true;
            if (!autoReply && lastBubble?.dir === "in") {
              void (async () => {
                try {
                  if (await hasPendingForHandle(paired, platform, m.thread_key)) return;
                  const candidates = await generateCandidates({
                    avatarName: paired,
                    personId,
                  });
                  await enqueueApproval(paired, {
                    platform,
                    person_id: personId,
                    sender_handle: m.thread_key,
                    participant: m.participant_name,
                    inbound_excerpt:
                      lastBubble.text.length > 140 ? lastBubble.text.slice(0, 139) + "…" : lastBubble.text,
                    candidates,
                  });
                  info("approvals.enqueued_from_scrape", {
                    platform,
                    handle: m.thread_key,
                    person_id: personId,
                  });
                } catch (e) {
                  warn("approvals.scrape_enqueue_failed", {
                    handle: m.thread_key,
                    err: String(e instanceof Error ? e.message : e),
                  });
                }
              })();
            }
          } catch (err) {
            warn("fan.create_failed", {
              platform,
              handle: m.thread_key,
              err: String(err),
            });
          }
        })();
      },
      onInstagramPosts: (m) => {
        // P1: persist each post as metadata.json + mirror into post_index +
        // append a row to post_stats_history. No comment scraping yet.
        void (async () => {
          const db = getIdentityDb();
          const platform = "instagram";
          for (const entry of m.posts) {
            try {
              const { meta, created } = await upsertPost(paired, {
                platform,
                caption: entry.caption,
                likes_count: entry.likes_count ?? 0,
                comments_count: entry.comments_count ?? 0,
                posted_at_text: entry.posted_at_text ?? entry.last_activity_text ?? "",
                ...(entry.posted_at_utime !== undefined ? { posted_at_utime: entry.posted_at_utime } : {}),
                ...(entry.thumbnail_url !== undefined ? { thumbnail_url: entry.thumbnail_url } : {}),
                ...(entry.post_url !== undefined ? { post_url: entry.post_url } : {}),
                ...(entry.media_url !== undefined ? { media_url: entry.media_url } : {}),
                ...(entry.media_type !== undefined ? { media_type: entry.media_type } : {}),
              });

              if (db) {
                const postedIso =
                  meta.posted_at_iso ??
                  (meta.posted_at_utime !== null
                    ? new Date(meta.posted_at_utime * 1000).toISOString()
                    : null);
                db.prepare(
                  `INSERT INTO post_index
                     (post_id, avatar_id, platform, post_url, media_url, thumbnail_url,
                      media_type, caption, posted_at_iso, posted_at_utime,
                      first_scraped_at, last_scraped_at, likes_count, comments_count)
                   VALUES (@post_id, @avatar_id, @platform, @post_url, @media_url, @thumbnail_url,
                     @media_type, @caption, @posted_at_iso, @posted_at_utime,
                     @first_scraped_at, @last_scraped_at, @likes_count, @comments_count)
                   ON CONFLICT(post_id) DO UPDATE SET
                     post_url       = excluded.post_url,
                     media_url      = excluded.media_url,
                     thumbnail_url  = excluded.thumbnail_url,
                     media_type     = excluded.media_type,
                     caption        = excluded.caption,
                     posted_at_iso  = excluded.posted_at_iso,
                     posted_at_utime= excluded.posted_at_utime,
                     last_scraped_at= excluded.last_scraped_at,
                     likes_count    = excluded.likes_count,
                     comments_count = excluded.comments_count`,
                ).run({
                  post_id: meta.post_id,
                  avatar_id: paired,
                  platform,
                  post_url: meta.post_url,
                  media_url: meta.media_url,
                  thumbnail_url: meta.thumbnail_url,
                  media_type: meta.media_type,
                  caption: meta.caption,
                  posted_at_iso: postedIso,
                  posted_at_utime: meta.posted_at_utime,
                  first_scraped_at: meta.first_scraped_at,
                  last_scraped_at: meta.last_scraped_at,
                  likes_count: meta.likes_count,
                  comments_count: meta.comments_count,
                });
                db.prepare(
                  `INSERT OR REPLACE INTO post_stats_history
                     (post_id, scraped_at, likes_count, comments_count)
                   VALUES (?, ?, ?, ?)`,
                ).run(meta.post_id, meta.last_scraped_at, meta.likes_count, meta.comments_count);
              }
              if (created)
                info("posts.created", { post_id: meta.post_id, caption: meta.caption.slice(0, 40) });
            } catch (err) {
              warn("posts.upsert_failed", {
                err: String(err instanceof Error ? err.message : err),
                caption: entry.caption.slice(0, 40),
              });
            }
          }
        })();
      },
      onInstagramPostDetail: (m) => {
        // P2: a single post's full detail + comments. We upsert the post
        // metadata (richer than the list-snapshot version — real caption,
        // direct media URL, accurate likes/comments), then write the
        // comments.jsonl + mirror into comment_index.
        void (async () => {
          const db = getIdentityDb();
          const platform = "instagram";
          try {
            const { meta } = await upsertPost(paired, {
              platform,
              caption: m.caption,
              likes_count: m.likes_count ?? 0,
              comments_count: m.comments_count ?? 0,
              posted_at_text: m.posted_at_text ?? "",
              ...(m.posted_at_utime !== undefined ? { posted_at_utime: m.posted_at_utime } : {}),
              ...(m.media_url !== undefined ? { media_url: m.media_url } : {}),
              ...(m.media_type !== undefined ? { media_type: m.media_type } : {}),
            });

            if (db) {
              db.prepare(
                `UPDATE post_index SET
                   meta_post_id   = ?,
                   media_url      = COALESCE(?, media_url),
                   media_type     = COALESCE(?, media_type),
                   caption        = ?,
                   likes_count    = ?,
                   comments_count = ?,
                   last_scraped_at= ?
                 WHERE post_id = ?`,
              ).run(
                m.meta_post_id,
                m.media_url ?? null,
                m.media_type ?? null,
                meta.caption,
                meta.likes_count,
                meta.comments_count,
                meta.last_scraped_at,
                meta.post_id,
              );
            }

            // Resolve commenter handles → person_id when known (creating
            // person records on first sight, mirroring the DM pipeline).
            const enriched = await Promise.all(
              m.comments.map(async (c) => {
                let personId = await resolveIdentity(paired, platform, c.commenter_handle);
                if (personId === null) {
                  try {
                    personId = await createPerson(paired, platform, c.commenter_handle);
                  } catch (e) {
                    warn("comments.createPerson_failed", {
                      handle: c.commenter_handle,
                      err: String(e instanceof Error ? e.message : e),
                    });
                  }
                }
                if (personId !== null) {
                  try {
                    await upsertProfile(paired, personId, {
                      display_name: c.commenter_display,
                      last_seen_ts: new Date(c.utime * 1000).toISOString(),
                      ...(c.commenter_avatar_url !== undefined ? { avatar_url: c.commenter_avatar_url } : {}),
                    });
                  } catch {
                    // non-fatal
                  }
                }
                return {
                  comment_id: computeCommentId({
                    handle: c.commenter_handle,
                    utime: c.utime,
                    text: c.text,
                  }),
                  post_id: meta.post_id,
                  commenter_handle: c.commenter_handle,
                  commenter_display: c.commenter_display,
                  ...(c.commenter_avatar_url !== undefined
                    ? { commenter_avatar_url: c.commenter_avatar_url }
                    : {}),
                  person_id: personId,
                  text: c.text,
                  utime: c.utime,
                  ts_relative: c.ts_relative,
                  likes_count: c.likes_count,
                };
              }),
            );

            const result = await upsertComments(paired, platform, meta.post_id, enriched);

            if (db) {
              const insertStmt = db.prepare(
                `INSERT INTO comment_index
                   (comment_id, post_id, avatar_id, person_id, commenter_handle,
                    utime, text_preview, likes_count, status,
                    first_seen_at, last_seen_at)
                 VALUES (@comment_id, @post_id, @avatar_id, @person_id, @commenter_handle,
                   @utime, @text_preview, @likes_count, @status,
                   @first_seen_at, @last_seen_at)
                 ON CONFLICT(comment_id) DO UPDATE SET
                   likes_count   = excluded.likes_count,
                   last_seen_at  = excluded.last_seen_at,
                   text_preview  = excluded.text_preview,
                   person_id     = COALESCE(excluded.person_id, comment_index.person_id)`,
              );
              const txn = db.transaction((rows: typeof result.all) => {
                for (const r of rows) {
                  insertStmt.run({
                    comment_id: r.comment_id,
                    post_id: r.post_id,
                    avatar_id: paired,
                    person_id: r.person_id ?? null,
                    commenter_handle: r.commenter_handle,
                    utime: r.utime,
                    text_preview: r.text.slice(0, 200),
                    likes_count: r.likes_count,
                    status: r.status,
                    first_seen_at: r.first_seen_at,
                    last_seen_at: r.last_seen_at,
                  });
                }
              });
              txn(result.all);
            }

            info("comments.scraped", {
              post_id: meta.post_id,
              meta_post_id: m.meta_post_id,
              new: result.created.length,
              updated: result.updated.length,
              total: result.all.length,
              exhaustive: m.exhaustive,
            });
          } catch (e) {
            warn("comments.upsert_failed", {
              meta_post_id: m.meta_post_id,
              err: String(e instanceof Error ? e.message : e),
            });
          }
        })();
      },
    });
    const liveBridge = bridge;
    app.get(
      "/ws/extension",
      upgradeWebSocket(() => ({
        onOpen: (_evt: unknown, ws: unknown) => liveBridge.onOpen(ws as never),
        onClose: () => liveBridge.onClose(),
        onMessage: (evt: { data: unknown }, ws: unknown) =>
          liveBridge.onMessage(ws as never, typeof evt.data === "string" ? evt.data : ""),
      })),
    );
    info("ws.extension.mounted", { avatar: paired });
  } else {
    info("ws.extension.skipped", { reason: "extension config not set" });
  }

  mountExtensionStatus(app, () => ({
    connected: bridge?.isConnected() ?? false,
    paired_avatar: paired ?? null,
  }));

  mountDmSend(app, {
    pushOutbound: (m) => {
      if (bridge) bridge.pushOutbound(m);
      else if (paired) outboundQueue.enqueue(paired, m);
      else warn("dm.send.no_extension_config", {});
    },
  });

  mountInboxRefresh(app, {
    pushRefresh: (m) => {
      if (bridge) bridge.pushRefresh(m);
      else if (paired) outboundQueue.enqueue(paired, m);
      else warn("inbox.refresh.no_extension_config", {});
    },
  });

  app.route("/health", health);
  app.route("/config", configRoute);
  app.route("/avatars", avatars);
  app.route("/generate", generate);

  // Per-avatar sub-routes — share an avatarName-extracting middleware.
  const perAvatar = new Hono<{ Variables: { avatarName: string } }>();
  perAvatar.use("/:name/*", async (c, next) => {
    c.set("avatarName", c.req.param("name"));
    await next();
  });
  perAvatar.route("/:name/events", events);
  perAvatar.route("/:name/memory", memory);
  perAvatar.route("/:name/state", state);
  perAvatar.route("/:name/assets", assets);
  perAvatar.route("/:name/posts", avatarPosts);
  perAvatar.route("/:name/scraped-posts", postsListRoute);
  perAvatar.route("/:name/inbox", inboxRoute);
  perAvatar.route("/:name/home", homeRoute);
  perAvatar.route("/:name/fans", fansRoute);
  perAvatar.route("/:name/playground", playgroundRoute);
  perAvatar.route("/:name/rules", rulesRoute);
  perAvatar.route(
    "/:name/approvals",
    makeApprovalsRoute({
      pushOutbound: (m) => {
        if (bridge) bridge.pushOutbound(m);
        else if (paired) outboundQueue.enqueue(paired, m);
        else warn("approvals.no_extension_config", {});
      },
    }),
  );

  app.route("/avatars", perAvatar);
  app.route("/posts", allPosts);

  const server = serve({ fetch: app.fetch, port }, () =>
    info("listening", { port, url: `http://localhost:${port}` }),
  );
  injectWebSocket(server);
}

void main();
