// apps/server/tests/routes-avatars.test.ts
// Integration tests for the /avatars REST surface.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { AvatarBundle, AvatarSummary } from "@personae/persona";

let dir: string;
let app: Hono;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "personae-srv-"));
  process.env.PERSONAE_HOME = dir;
  const { initDb } = await import("../src/db.js");
  await initDb();
  const { avatars } = await import("../src/routes/avatars.js");
  app = new Hono();
  app.route("/avatars", avatars);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("POST /avatars", () => {
  it("creates an avatar and returns it", async () => {
    const res = await app.request("/avatars", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Maya", tagline: "x", born: "2024", forbidden_topics: ["x"] }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as AvatarBundle;
    expect(body.identity.name).toBe("Maya");
  });

  it("400s on invalid input", async () => {
    const res = await app.request("/avatars", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tagline: "x" }),
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /avatars", () => {
  it("lists created avatars", async () => {
    await app.request("/avatars", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] }),
    });
    const res = await app.request("/avatars");
    const body = (await res.json()) as AvatarSummary[];
    expect(body.length).toBe(1);
    expect(body[0]?.name).toBe("M");
  });
});
