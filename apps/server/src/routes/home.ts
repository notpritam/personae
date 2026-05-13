// apps/server/src/routes/home.ts
// Read-only endpoints over the scraped Business Suite Home snapshot — what
// the dashboard surfaces. The extension is the writer (via the WS bridge);
// these are the reader.

import { Hono } from "hono";
import { listAllHomeSnapshots, readHomeSnapshot } from "@personae/persona";

export const home = new Hono<{ Variables: { avatarName: string } }>();

home.get("/", async (c) => {
  const name = c.get("avatarName");
  const snaps = await listAllHomeSnapshots(name);
  return c.json(snaps);
});

home.get("/:platform", async (c) => {
  const name = c.get("avatarName");
  const platform = c.req.param("platform");
  const snap = await readHomeSnapshot(name, platform);
  if (snap === null) return c.json({ error: "not_found" }, 404);
  return c.json(snap);
});
