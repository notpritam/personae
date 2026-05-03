// packages/persona/tests/repo.test.ts
// Full CRUD lifecycle for an avatar on disk.

import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personae-repo-"));
  process.env.PERSONAE_HOME = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("avatar repo", () => {
  it("creates all four files on createAvatar", async () => {
    const { createAvatar } = await import("../src/repo.js");
    await createAvatar({
      name: "Maya",
      tagline: "psych dropout",
      born: "March 2004",
      forbidden_topics: ["politics"],
    });
    expect(existsSync(join(dir, "avatars/Maya/persona.md"))).toBe(true);
    expect(existsSync(join(dir, "avatars/Maya/voice.md"))).toBe(true);
    expect(existsSync(join(dir, "avatars/Maya/flux.md"))).toBe(true);
    expect(existsSync(join(dir, "avatars/Maya/identity.json"))).toBe(true);
  });

  it("readAvatar returns the bundle", async () => {
    const { createAvatar, readAvatar } = await import("../src/repo.js");
    await createAvatar({
      name: "Maya",
      tagline: "x",
      born: "2024",
      forbidden_topics: ["x"],
    });
    const bundle = await readAvatar("Maya");
    expect(bundle.identity.name).toBe("Maya");
    expect(bundle.persona.length).toBeGreaterThan(0);
  });

  it("listAvatars returns created avatars", async () => {
    const { createAvatar, listAvatars } = await import("../src/repo.js");
    await createAvatar({ name: "A", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await createAvatar({ name: "B", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const list = await listAvatars();
    expect(list.map((a) => a.name).sort()).toEqual(["A", "B"]);
  });

  it("updateAvatar updates identity.json updated_at", async () => {
    const { createAvatar, updateAvatar, readAvatar } = await import("../src/repo.js");
    await createAvatar({ name: "M", tagline: "old", born: "2024", forbidden_topics: ["x"] });
    const before = (await readAvatar("M")).identity.updated_at;
    await new Promise((r) => setTimeout(r, 10));
    await updateAvatar("M", { tagline: "new" });
    const after = await readAvatar("M");
    expect(after.identity.tagline).toBe("new");
    expect(after.identity.updated_at).not.toBe(before);
  });

  it("createAvatar throws if avatar already exists", async () => {
    const { createAvatar } = await import("../src/repo.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await expect(
      createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] }),
    ).rejects.toThrow(/already exists/);
  });
});
