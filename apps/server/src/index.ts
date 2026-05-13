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
import { inbox as inboxRoute, mountInboxRefresh } from "./routes/inbox.js";
import { home as homeRoute } from "./routes/home.js";
import { mountExtensionPairing, mountExtensionStatus } from "./routes/extension-pairing.js";
import { mountDmSend } from "./routes/dm-send.js";
import { ExtensionBridge } from "./ws/extension-bridge.js";
import { OutboundQueue } from "./ws/outbound-queue.js";
import {
  appendThreadMessages,
  createPerson,
  extensionSecretPath,
  readProfile,
  resolveIdentity,
  upsertProfile,
  writeHomeSnapshot,
  writeInboxList,
  writeInboxSnapshot,
} from "@personae/persona";
import type { Platform } from "@personae/types";
import { processInboundDM } from "./ig-handler.js";
import { generateReply } from "./claude-replier.js";
import { info, warn } from "./log.js";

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
          // Fan pipeline: ensure a person record exists for this sender, then
          // upsert profile with the latest scraped name / avatar / preview.
          // msg_count here is approximate (existing+incoming); step 3 will
          // recompute it from the canonical chat.jsonl post-mirror.
          try {
            let personId = await resolveIdentity(paired, platform, m.thread_key);
            if (personId === null) {
              personId = await createPerson(paired, platform, m.thread_key);
              info("fan.created", { platform, handle: m.thread_key, person_id: personId });
            }
            const existingProfile = await readProfile(paired, personId);
            const approxCount = (existingProfile?.msg_count ?? 0) + m.messages.length;
            const last = m.messages.at(-1);
            await upsertProfile(paired, personId, {
              display_name: m.participant_name,
              ...(m.participant_avatar_url !== undefined ? { avatar_url: m.participant_avatar_url } : {}),
              last_seen_ts: new Date().toISOString(),
              msg_count: approxCount,
              ...(last?.text !== undefined ? { last_preview: last.text } : {}),
            });
          } catch (err) {
            warn("fan.create_failed", {
              platform,
              handle: m.thread_key,
              err: String(err),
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
  perAvatar.route("/:name/inbox", inboxRoute);
  perAvatar.route("/:name/home", homeRoute);

  app.route("/avatars", perAvatar);
  app.route("/posts", allPosts);

  const server = serve({ fetch: app.fetch, port }, () =>
    info("listening", { port, url: `http://localhost:${port}` }),
  );
  injectWebSocket(server);
}

void main();
