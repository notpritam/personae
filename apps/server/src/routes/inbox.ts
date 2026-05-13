// apps/server/src/routes/inbox.ts
// Read-only endpoints over the scraped inbox state — what the dashboard
// surfaces. The extension is the writer (via the WS bridge); these are
// the reader.

import { Hono } from "hono";
import { listAllInboxSnapshots, readChatTail, readInboxSnapshot } from "@personae/persona";
import type { Platform } from "@personae/types";

const PLATFORMS = new Set<Platform>(["instagram", "facebook", "whatsapp"]);

function isPlatform(v: string): v is Platform {
  return PLATFORMS.has(v as Platform);
}

export const inbox = new Hono<{ Variables: { avatarName: string } }>();

inbox.get("/", async (c) => {
  const name = c.get("avatarName");
  const snaps = await listAllInboxSnapshots(name);
  return c.json(snaps);
});

inbox.get("/:platform/threads", async (c) => {
  const name = c.get("avatarName");
  const platform = c.req.param("platform");
  if (!isPlatform(platform)) return c.json({ error: "unknown platform" }, 400);
  const snap = await readInboxSnapshot(name, platform);
  return c.json(snap?.threads ?? []);
});

inbox.get("/:platform/:handle/messages", async (c) => {
  const name = c.get("avatarName");
  const platform = c.req.param("platform");
  if (!isPlatform(platform)) return c.json({ error: "unknown platform" }, 400);
  const handle = decodeURIComponent(c.req.param("handle"));
  const tail = await readChatTail(name, platform, handle, 200);
  return c.json(tail);
});
