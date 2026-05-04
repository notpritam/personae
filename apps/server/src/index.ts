// apps/server/src/index.ts
// Hono entry — binds localhost:<port> based on config.

import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { initDb } from "./db.js";
import { readConfig } from "./config.js";
import { info } from "./log.js";
import { health } from "./routes/health.js";
import { config as configRoute } from "./routes/config.js";
import { avatars } from "./routes/avatars.js";
import { generate } from "./routes/generate.js";
import { events } from "./routes/events.js";
import { memory } from "./routes/memory.js";
import { state } from "./routes/state.js";
import { assets } from "./routes/assets.js";
import { avatarPosts, allPosts } from "./routes/posts.js";

async function main(): Promise<void> {
  await initDb();
  const cfg = await readConfig();
  const port = cfg.preferences.backend_port;

  const app = new Hono();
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

  app.route("/avatars", perAvatar);
  app.route("/posts", allPosts);

  serve({ fetch: app.fetch, port }, () => info("listening", { port, url: `http://localhost:${port}` }));
}

void main();
