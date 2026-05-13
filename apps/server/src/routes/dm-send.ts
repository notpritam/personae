// apps/server/src/routes/dm-send.ts
// Operator-triggered outbound DM. Persists to chat.jsonl, hands off to the extension bridge.

import type { Hono } from "hono";
import { z } from "zod";
import { appendMessage } from "@personae/persona";
import type { OutboundReplyMsg } from "@personae/extension-bridge";

const Body = z.object({
  handle: z.string().min(1),
  text: z.string().min(1).max(2000),
});

const PlatformParam = z.enum(["instagram", "facebook", "whatsapp"]);

const MARKER = "​"; // zero-width space

export interface SendDeps {
  pushOutbound: (m: OutboundReplyMsg) => void;
}

export function mountDmSend(app: Hono, deps: SendDeps): void {
  app.post("/avatars/:name/dm/:platform/send", async (c) => {
    const name = c.req.param("name");
    const platformParam = c.req.param("platform");
    const platformV = PlatformParam.safeParse(platformParam);
    if (!platformV.success) {
      return c.json({ error: `unsupported platform: ${platformParam}` }, 400);
    }
    const platform = platformV.data;

    const v = Body.safeParse(await c.req.json().catch(() => null));
    if (!v.success) return c.json({ error: v.error.flatten() }, 400);

    await appendMessage(name, platform, v.data.handle, {
      ts: new Date().toISOString(),
      dir: "out",
      text: v.data.text,
    });
    deps.pushOutbound({
      type: "outbound_reply",
      platform,
      thread_url: "",
      sender_handle: v.data.handle,
      text: v.data.text,
      marker: MARKER,
    });
    return c.json({ ok: true, marker: MARKER });
  });
}
