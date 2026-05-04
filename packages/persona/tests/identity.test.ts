// packages/persona/tests/identity.test.ts
// Tests for the identity layer (identity_map.jsonl + SQLite cache).

import Database from "better-sqlite3";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
let dbPath: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "personae-id-"));
  process.env.PERSONAE_HOME = dir;
  dbPath = join(dir, "db.sqlite");
  const sqlite = new Database(dbPath);
  sqlite.exec(`
    CREATE TABLE identity_index (
      avatar_id  TEXT NOT NULL,
      platform   TEXT NOT NULL,
      handle     TEXT NOT NULL,
      person_id  TEXT NOT NULL,
      linked_at  TEXT NOT NULL,
      PRIMARY KEY (avatar_id, platform, handle)
    );
  `);
  sqlite.close();
  const { setIdentityDb } = await import("../src/identity.js");
  setIdentityDb(new Database(dbPath));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("identity layer", () => {
  it("resolveIdentity returns null for unknown handle", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { resolveIdentity } = await import("../src/identity.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    expect(await resolveIdentity("M", "instagram", "@unknown")).toBeNull();
  });

  it("createPerson generates prs_* id + writes identities.json + identity_map", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { createPerson, resolveIdentity } = await import("../src/identity.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const id = await createPerson("M", "instagram", "@user447");
    expect(id).toMatch(/^prs_/);
    expect(await resolveIdentity("M", "instagram", "@user447")).toBe(id);
    expect(existsSync(join(dir, "avatars/M/people", id, "identities.json"))).toBe(true);
    expect(existsSync(join(dir, "avatars/M/identity_map.jsonl"))).toBe(true);
  });

  it("createPerson is idempotent when handle already linked", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { createPerson } = await import("../src/identity.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const id1 = await createPerson("M", "instagram", "@user447");
    const id2 = await createPerson("M", "instagram", "@user447");
    expect(id2).toBe(id1);
  });

  it("identitiesOf returns all (platform, handle) for a person", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { createPerson, addIdentity, identitiesOf } = await import("../src/identity.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const id = await createPerson("M", "instagram", "@user447");
    await addIdentity("M", id, "telegram", "@john_doe");
    const list = await identitiesOf("M", id);
    expect(list).toHaveLength(2);
    expect(list.map((e) => e.platform).sort()).toEqual(["instagram", "telegram"]);
  });

  it("addIdentity rejects when (platform, handle) already linked to a different person", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { createPerson, addIdentity } = await import("../src/identity.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const a = await createPerson("M", "instagram", "@user447");
    const b = await createPerson("M", "instagram", "@user448");
    await expect(addIdentity("M", b, "instagram", "@user447")).rejects.toThrow(/already linked/);
    void a; // avoid unused-var lint
  });
});
