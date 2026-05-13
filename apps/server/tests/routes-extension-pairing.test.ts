// apps/server/tests/routes-extension-pairing.test.ts
// GET /extension/secret + POST /extension/rotate behaviour.

import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { mountExtensionPairing } from "../src/routes/extension-pairing.js";
import { extensionSecretPath } from "@personae/persona";

let cleanup: () => void;

beforeEach(() => {
  const home = mkdtempSync(join(tmpdir(), "pn-"));
  process.env.PERSONAE_HOME = home;
  cleanup = () => rmSync(home, { recursive: true, force: true });
  return cleanup;
});

describe("GET /extension/secret", () => {
  it("creates a secret on first call and returns the same value on second call", async () => {
    const app = new Hono();
    mountExtensionPairing(app);
    const r1 = await app.request("/extension/secret");
    expect(r1.status).toBe(200);
    const { secret: s1 } = (await r1.json()) as { secret: string };
    expect(s1).toMatch(/^[0-9a-f]{64}$/);
    expect(existsSync(extensionSecretPath())).toBe(true);
    expect(readFileSync(extensionSecretPath(), "utf8").trim()).toBe(s1);
    expect(statSync(extensionSecretPath()).mode & 0o777).toBe(0o600);

    const r2 = await app.request("/extension/secret");
    const { secret: s2 } = (await r2.json()) as { secret: string };
    expect(s2).toBe(s1);
  });
});

describe("POST /extension/rotate", () => {
  it("replaces the existing secret", async () => {
    const app = new Hono();
    mountExtensionPairing(app);
    const before = ((await (await app.request("/extension/secret")).json()) as { secret: string }).secret;
    const r = await app.request("/extension/rotate", { method: "POST" });
    expect(r.status).toBe(200);
    const { secret: after } = (await r.json()) as { secret: string };
    expect(after).not.toEqual(before);
    expect(after).toMatch(/^[0-9a-f]{64}$/);
  });
});
