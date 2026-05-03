// apps/server/src/routes/health.ts
// GET /health returns {ok, version} for liveness checks.

import { Hono } from "hono";

const VERSION = "0.1.0";

export const health = new Hono();
health.get("/", (c) => c.json({ ok: true, version: VERSION }));
