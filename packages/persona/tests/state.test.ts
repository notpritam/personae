// packages/persona/tests/state.test.ts
// Tests for daily-state CRUD on state.json.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personae-state-"));
  process.env.PERSONAE_HOME = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("avatar state", () => {
  it("returns empty default state when no file exists", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { readState } = await import("../src/state.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const s = await readState("M");
    expect(s.schema_version).toBe(1);
    expect(s.mood).toBeNull();
    expect(s.activity).toBeNull();
    expect(s.location).toBeNull();
    expect(typeof s.last_updated).toBe("string");
  });

  it("updates state and bumps last_updated", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { readState, updateState } = await import("../src/state.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const before = (await readState("M")).last_updated;
    await new Promise((r) => setTimeout(r, 10));
    const after = await updateState("M", { mood: "anxious", activity: "reading" });
    expect(after.mood).toBe("anxious");
    expect(after.activity).toBe("reading");
    expect(after.location).toBeNull();
    expect(after.last_updated).not.toBe(before);
  });

  it("partial update preserves untouched fields", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { updateState, readState } = await import("../src/state.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await updateState("M", { mood: "happy", location: "Berlin" });
    await updateState("M", { mood: "sad" });
    const s = await readState("M");
    expect(s.mood).toBe("sad");
    expect(s.location).toBe("Berlin");
  });

  it("setting a field to null clears it", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { updateState, readState } = await import("../src/state.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await updateState("M", { mood: "happy" });
    await updateState("M", { mood: null });
    expect((await readState("M")).mood).toBeNull();
  });

  it("rejects strings over 200 chars", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { updateState } = await import("../src/state.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const tooLong = "x".repeat(201);
    await expect(updateState("M", { mood: tooLong })).rejects.toThrow();
  });
});
