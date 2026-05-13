// apps/server/src/routes/inbox.ts
// Read-only endpoints over the scraped inbox state. The extension is the
// writer (via the WS bridge); these expose what the dashboard surfaces.
//
//   GET /                                    -> InboxList[] across known platforms
//   GET /:platform                            -> InboxList or 404
//   GET /:platform/:thread_key/messages       -> ScrapedThreadDoc or 404

import { Hono } from "hono";
import { listAllInboxLists, readInboxList, readThreadMessages } from "@personae/persona";

export const inbox = new Hono<{ Variables: { avatarName: string } }>();

inbox.get("/", async (c) => {
  const name = c.get("avatarName");
  const lists = await listAllInboxLists(name);
  return c.json(lists);
});

inbox.get("/:platform", async (c) => {
  const name = c.get("avatarName");
  const platform = c.req.param("platform");
  const doc = await readInboxList(name, platform);
  if (!doc) return c.json({ error: "not_found" }, 404);
  return c.json(doc);
});

inbox.get("/:platform/:thread_key/messages", async (c) => {
  const name = c.get("avatarName");
  const platform = c.req.param("platform");
  const threadKey = decodeURIComponent(c.req.param("thread_key"));
  const doc = await readThreadMessages(name, platform, threadKey);
  if (!doc) return c.json({ error: "not_found" }, 404);
  return c.json(doc);
});
