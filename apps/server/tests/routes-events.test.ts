// apps/server/tests/routes-events.test.ts
// Integration tests for /avatars/:name/events.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";

let dir: string;
let app: Hono;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "personae-srv-events-"));
  process.env.PERSONAE_HOME = dir;
  const { initDb } = await import("../src/db.js");
  await initDb();
  const { avatars } = await import("../src/routes/avatars.js");
  const { events } = await import("../src/routes/events.js");

  // Mirror the production mounting in a minimal way for tests.
  const perAvatar = new Hono<{ Variables: { avatarName: string } }>();
  perAvatar.use("/:name/*", async (c, next) => {
    c.set("avatarName", c.req.param("name"));
    await next();
  });
  perAvatar.route("/:name/events", events);

  app = new Hono();
  app.route("/avatars", avatars);
  app.route("/avatars", perAvatar);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

async function createMaya(): Promise<void> {
  await app.request("/avatars", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Maya", tagline: "x", born: "2024", forbidden_topics: ["x"] }),
  });
}

interface EventRow {
  id: string;
  title: string;
}

describe("POST /avatars/:name/events", () => {
  it("creates an event", async () => {
    await createMaya();
    const res = await app.request("/avatars/Maya/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ date: "2024-03-15", title: "Moved" }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as EventRow;
    expect(body.id).toMatch(/^evt_/);
  });

  it("400s on missing title", async () => {
    await createMaya();
    const res = await app.request("/avatars/Maya/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ date: "2024-03-15" }),
    });
    expect(res.status).toBe(400);
  });
});

describe("GET/PATCH/DELETE /avatars/:name/events", () => {
  it("lists, updates, and deletes events", async () => {
    await createMaya();
    const create = await app.request("/avatars/Maya/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ date: "2024-03-15", title: "old" }),
    });
    const evt = (await create.json()) as EventRow;
    const list = (await (await app.request("/avatars/Maya/events")).json()) as EventRow[];
    expect(list).toHaveLength(1);

    await app.request(`/avatars/Maya/events/${evt.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "new" }),
    });
    const list2 = (await (await app.request("/avatars/Maya/events")).json()) as EventRow[];
    expect(list2[0]?.title).toBe("new");

    const del = await app.request(`/avatars/Maya/events/${evt.id}`, { method: "DELETE" });
    expect(del.status).toBe(204);
    const list3 = (await (await app.request("/avatars/Maya/events")).json()) as EventRow[];
    expect(list3).toHaveLength(0);
  });
});
