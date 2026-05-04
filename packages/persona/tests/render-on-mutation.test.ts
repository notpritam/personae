// packages/persona/tests/render-on-mutation.test.ts
// Verifies events/memory mutations auto-trigger persona.md re-render when the
// include_in_persona_md flag is set.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personae-rom-"));
  process.env.PERSONAE_HOME = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

const personaMdOf = (name: string): string => readFileSync(join(dir, `avatars/${name}/persona.md`), "utf8");

describe("auto re-render of persona.md on mutation", () => {
  it("addEvent with include_in_persona_md=true triggers a re-render", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await addEvent("M", {
      date: "2024-03-15",
      title: "Moved to Berlin",
      description: "",
      include_in_persona_md: true,
    });
    expect(personaMdOf("M")).toContain("Moved to Berlin");
  });

  it("addEvent with include_in_persona_md=false does NOT add to AUTO block", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await addEvent("M", {
      date: "2024-03-15",
      title: "Hidden",
      description: "",
      include_in_persona_md: false,
    });
    expect(personaMdOf("M")).not.toContain("Hidden");
  });

  it("updateEvent flipping flag from true→false removes it from persona.md", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent, updateEvent } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const evt = await addEvent("M", {
      date: "2024-03-15",
      title: "Moved",
      description: "",
      include_in_persona_md: true,
    });
    expect(personaMdOf("M")).toContain("Moved");
    await updateEvent("M", evt.id, { include_in_persona_md: false });
    expect(personaMdOf("M")).not.toContain("Moved");
  });

  it("deleteEvent removes it from the AUTO block", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent, deleteEvent } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const evt = await addEvent("M", {
      date: "2024-03-15",
      title: "Moved",
      description: "",
      include_in_persona_md: true,
    });
    expect(personaMdOf("M")).toContain("Moved");
    await deleteEvent("M", evt.id);
    expect(personaMdOf("M")).not.toContain("Moved");
  });

  it("addMemoryEntry with include_in_persona_md=true triggers a re-render", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry } = await import("../src/character-memory.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await addMemoryEntry("M", {
      category: "personality",
      key: "humor",
      value: "dry",
      include_in_persona_md: true,
    });
    expect(personaMdOf("M")).toContain("humor: dry");
  });

  it("operator content survives multiple mutations (re-renders preserve OPERATOR block)", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent } = await import("../src/events.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["politics"] });
    await addEvent("M", { date: "2024-03-15", title: "evt1", description: "", include_in_persona_md: true });
    await addEvent("M", { date: "2024-04-15", title: "evt2", description: "", include_in_persona_md: true });
    const md = personaMdOf("M");
    expect(md).toContain("politics"); // operator content preserved
    expect(md).toContain("**Tagline:** x"); // operator content preserved
    expect(md).toContain("evt1");
    expect(md).toContain("evt2");
  });
});
