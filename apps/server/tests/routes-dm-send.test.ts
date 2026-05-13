// apps/server/tests/routes-dm-send.test.ts
// POST /avatars/:name/dm/:platform/send — operator-triggered reply.

import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Hono } from "hono";
import { setIdentityDb, readChatTail } from "@personae/persona";
import { mountDmSend } from "../src/routes/dm-send.js";

interface PushSpy {
  calls: unknown[];
  push: (m: unknown) => void;
}
function makeBridge(): PushSpy {
  return {
    calls: [],
    push(m) {
      this.calls.push(m);
    },
  };
}

let cleanup: () => void;

beforeEach(() => {
  const home = mkdtempSync(join(tmpdir(), "pn-"));
  process.env.PERSONAE_HOME = home;
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE identity_index (avatar_id TEXT, platform TEXT, handle TEXT, person_id TEXT, linked_at TEXT, PRIMARY KEY (avatar_id, platform, handle));
    CREATE TABLE fan_index (avatar_id TEXT, person_id TEXT, msg_count INTEGER, last_seen TEXT, PRIMARY KEY (avatar_id, person_id));
  `);
  setIdentityDb(db);
  cleanup = () => rmSync(home, { recursive: true, force: true });
  return cleanup;
});

describe("POST /avatars/:name/dm/:platform/send", () => {
  it("appends outbound to chat.jsonl and forwards to bridge.pushOutbound for instagram", async () => {
    const bridge = makeBridge();
    const app = new Hono();
    mountDmSend(app, { pushOutbound: (m) => bridge.push(m) });

    const res = await app.request("/avatars/maya/dm/instagram/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle: "janedoe", text: "hi back" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, marker: "​" });

    const tail = await readChatTail("maya", "instagram", "janedoe", 10);
    expect(tail[0]!.text).toBe("hi back");
    expect(tail[0]!.dir).toBe("out");
    expect(bridge.calls).toHaveLength(1);
    const first = bridge.calls[0] as { platform: string; marker: string; text: string };
    expect(first.platform).toBe("instagram");
    expect(first.marker).toBe("​");
    expect(first.text).toBe("hi back");
  });

  it("routes facebook and whatsapp distinctly", async () => {
    const bridge = makeBridge();
    const app = new Hono();
    mountDmSend(app, { pushOutbound: (m) => bridge.push(m) });

    for (const platform of ["facebook", "whatsapp"] as const) {
      const res = await app.request(`/avatars/maya/dm/${platform}/send`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ handle: "user", text: `ping ${platform}` }),
      });
      expect(res.status).toBe(200);
    }
    expect(bridge.calls).toHaveLength(2);
    expect((bridge.calls[0] as { platform: string }).platform).toBe("facebook");
    expect((bridge.calls[1] as { platform: string }).platform).toBe("whatsapp");

    expect((await readChatTail("maya", "facebook", "user", 10))[0]!.text).toBe("ping facebook");
    expect((await readChatTail("maya", "whatsapp", "user", 10))[0]!.text).toBe("ping whatsapp");
  });

  it("rejects invalid body (missing text)", async () => {
    const app = new Hono();
    mountDmSend(app, { pushOutbound: () => {} });
    const res = await app.request("/avatars/maya/dm/instagram/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle: "x" }),
    });
    expect(res.status).toBe(400);
  });

  it("rejects unsupported platform", async () => {
    const app = new Hono();
    mountDmSend(app, { pushOutbound: () => {} });
    const res = await app.request("/avatars/maya/dm/telegram/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle: "x", text: "y" }),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/unsupported platform/);
  });

  it("rejects oversized text (> 2000 chars)", async () => {
    const app = new Hono();
    mountDmSend(app, { pushOutbound: () => {} });
    const res = await app.request("/avatars/maya/dm/instagram/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ handle: "x", text: "z".repeat(2001) }),
    });
    expect(res.status).toBe(400);
  });
});
