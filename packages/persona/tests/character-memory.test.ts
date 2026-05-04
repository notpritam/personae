// packages/persona/tests/character-memory.test.ts
// Tests for character self-knowledge memory CRUD (operator-authored, not chat-extracted).

import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personae-cmem-"));
  process.env.PERSONAE_HOME = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("character memory", () => {
  it("adds an entry with prefixed id", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry, listMemory } = await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const m = await addMemoryEntry("M", {
      category: "personality",
      key: "humor",
      value: "dry, self-deprecating",
    });
    expect(m.id).toMatch(/^mem_/);
    expect(m.category).toBe("personality");
    expect(await listMemory("M")).toHaveLength(1);
  });

  it("rejects invalid category", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry } = await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await expect(
      // @ts-expect-error invalid category
      addMemoryEntry("M", { category: "bogus", key: "k", value: "v" }),
    ).rejects.toThrow();
  });

  it("rejects empty key or value", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry } = await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await expect(addMemoryEntry("M", { category: "personality", key: "", value: "v" })).rejects.toThrow();
    await expect(addMemoryEntry("M", { category: "personality", key: "k", value: "" })).rejects.toThrow();
  });

  it("updates and bumps updated_at", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry, updateMemoryEntry, listMemory } = await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const m = await addMemoryEntry("M", { category: "preferences", key: "music", value: "lana del rey" });
    await new Promise((r) => setTimeout(r, 10));
    await updateMemoryEntry("M", m.id, { value: "lana del rey + alex g" });
    const list = await listMemory("M");
    expect(list[0]?.value).toContain("alex g");
    expect(list[0]?.updated_at).not.toBe(m.updated_at);
  });

  it("deletes an entry", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry, deleteMemoryEntry, listMemory } = await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const m = await addMemoryEntry("M", { category: "personality", key: "k", value: "v" });
    await deleteMemoryEntry("M", m.id);
    expect(await listMemory("M")).toEqual([]);
  });

  it("throws on update/delete of non-existent id", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { updateMemoryEntry, deleteMemoryEntry } = await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await expect(updateMemoryEntry("M", "mem_nope", { value: "x" })).rejects.toThrow();
    await expect(deleteMemoryEntry("M", "mem_nope")).rejects.toThrow();
  });

  it("renders memory.md grouped by category after mutation", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry } = await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await addMemoryEntry("M", { category: "personality", key: "humor", value: "dry" });
    await addMemoryEntry("M", { category: "preferences", key: "music", value: "lana" });
    await addMemoryEntry("M", { category: "personality", key: "energy", value: "low-key" });
    const md = readFileSync(join(dir, "avatars/M/memory.md"), "utf8");
    expect(md).toContain("## Personality");
    expect(md).toContain("- **humor**: dry");
    expect(md).toContain("- **energy**: low-key");
    expect(md).toContain("## Preferences");
    expect(md).toContain("- **music**: lana");
  });

  it("memory.md exists even when empty after first mutation+delete", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry, deleteMemoryEntry } = await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const m = await addMemoryEntry("M", { category: "personality", key: "k", value: "v" });
    await deleteMemoryEntry("M", m.id);
    expect(existsSync(join(dir, "avatars/M/memory.md"))).toBe(true);
  });
});
