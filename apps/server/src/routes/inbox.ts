// apps/server/src/routes/inbox.ts
// Read-only endpoints over the scraped inbox state. The extension is the
// writer (via the WS bridge); these expose what the dashboard surfaces.
//
//   GET  /                                          -> InboxList[] across known platforms
//   GET  /:platform                                  -> InboxList or 404
//   GET  /:platform/:thread_key/messages             -> ScrapedThreadDoc or 404
//   POST /:platform/refresh                          -> nudge extension to refresh inbox list
//   POST /:platform/:thread_key/refresh              -> nudge extension to refresh one thread
//   POST /:platform/:thread_key/deep-rescrape        -> nudge extension to deep-rescrape a thread
//
// The POST endpoints are wired by mountInboxRefresh in index.ts so the
// route handlers can call ExtensionBridge.pushRefresh without importing
// the bridge module directly.

import type { Hono } from "hono";
import { Hono as HonoCtor } from "hono";
import { listAllInboxLists, readInboxList, readThreadMessages } from "@personae/persona";
import type { RefreshRequestMsg } from "@personae/extension-bridge";

export const inbox = new HonoCtor<{ Variables: { avatarName: string } }>();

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

export interface InboxRefreshDeps {
  pushRefresh: (m: RefreshRequestMsg) => void;
}

export function mountInboxRefresh(app: Hono, deps: InboxRefreshDeps): void {
  app.post("/avatars/:name/inbox/:platform/refresh", (c) => {
    deps.pushRefresh({ type: "refresh_request", scope: "all" });
    return c.json({ ok: true });
  });
  app.post("/avatars/:name/inbox/:platform/:thread_key/refresh", (c) => {
    const threadKey = decodeURIComponent(c.req.param("thread_key"));
    deps.pushRefresh({ type: "refresh_request", scope: "thread", thread_key: threadKey });
    return c.json({ ok: true });
  });
  app.post("/avatars/:name/inbox/:platform/:thread_key/deep-rescrape", (c) => {
    const threadKey = decodeURIComponent(c.req.param("thread_key"));
    deps.pushRefresh({ type: "refresh_request", scope: "deep_thread", thread_key: threadKey });
    return c.json({ ok: true });
  });
}
