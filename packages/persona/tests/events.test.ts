// packages/persona/tests/events.test.ts
// Tests for event timeline CRUD.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personae-events-"));
  process.env.PERSONAE_HOME = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("events", () => {
  it("creates an event and returns it with prefixed id", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent, listEvents } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const evt = await addEvent("M", { date: "2024-03-15", title: "Moved to Berlin", description: "" });
    expect(evt.id).toMatch(/^evt_/);
    const list = await listEvents("M");
    expect(list).toHaveLength(1);
    expect(list[0]?.title).toBe("Moved to Berlin");
  });

  it("rejects empty title", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await expect(addEvent("M", { date: "2024-03-15", title: "", description: "" })).rejects.toThrow();
  });

  it("updates an event and bumps updated_at", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent, updateEvent, listEvents } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const evt = await addEvent("M", { date: "2024-03-15", title: "old", description: "" });
    await new Promise((r) => setTimeout(r, 10));
    await updateEvent("M", evt.id, { title: "new" });
    const list = await listEvents("M");
    expect(list[0]?.title).toBe("new");
    expect(list[0]?.updated_at).not.toBe(evt.updated_at);
  });

  it("deletes an event", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent, deleteEvent, listEvents } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const evt = await addEvent("M", { date: "2024-03-15", title: "x", description: "" });
    await deleteEvent("M", evt.id);
    expect(await listEvents("M")).toEqual([]);
  });

  it("throws on update/delete of non-existent id", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { updateEvent, deleteEvent } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await expect(updateEvent("M", "evt_nope", { title: "x" })).rejects.toThrow();
    await expect(deleteEvent("M", "evt_nope")).rejects.toThrow();
  });

  it("lists events sorted by date ascending", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent, listEvents } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await addEvent("M", { date: "2024-08-01", title: "second", description: "" });
    await addEvent("M", { date: "2024-03-15", title: "first", description: "" });
    const list = await listEvents("M");
    expect(list.map((e) => e.title)).toEqual(["first", "second"]);
  });
});
