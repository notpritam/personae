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

async function main(): Promise<void> {
  await initDb();
  const cfg = await readConfig();
  const port = cfg.preferences.backend_port;

  const app = new Hono();
  app.route("/health", health);
  app.route("/config", configRoute);
  app.route("/avatars", avatars);
  app.route("/generate", generate);

  serve({ fetch: app.fetch, port }, () => info("listening", { port, url: `http://localhost:${port}` }));
}

void main();
