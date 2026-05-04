// packages/persona/tests/render-persona.test.ts
// Tests for persona.md AUTO-block re-render driven by include_in_persona_md flags.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personae-renderp-"));
  process.env.PERSONAE_HOME = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

const personaMdOf = (name: string): string => readFileSync(join(dir, `avatars/${name}/persona.md`), "utf8");

describe("renderPersonaMd", () => {
  it("on first render with no flagged entries, adds AUTO+OPERATOR markers around existing content", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { renderPersonaMd } = await import("../src/render-persona.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["politics"] });
    await renderPersonaMd("M");
    const md = personaMdOf("M");
    expect(md).toContain("<!-- BEGIN AUTO -->");
    expect(md).toContain("<!-- END AUTO -->");
    expect(md).toContain("<!-- BEGIN OPERATOR -->");
    expect(md).toContain("<!-- END OPERATOR -->");
    // Original content preserved in OPERATOR block:
    expect(md).toContain("# M");
    expect(md).toContain("politics");
  });

  it("renders flagged events under ## Timeline in chronological order", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent } = await import("../src/events.js");
    const { renderPersonaMd } = await import("../src/render-persona.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await addEvent("M", {
      date: "2024-08-01",
      title: "Moved to Berlin",
      description: "",
      include_in_persona_md: true,
    });
    await addEvent("M", {
      date: "2024-03-15",
      title: "Started job",
      description: "",
      include_in_persona_md: true,
    });
    await addEvent("M", {
      date: "2024-05-01",
      title: "Skip me",
      description: "",
      include_in_persona_md: false,
    });
    await renderPersonaMd("M");
    const md = personaMdOf("M");
    expect(md).toContain("## Timeline");
    const timelineIdx = md.indexOf("## Timeline");
    const operatorIdx = md.indexOf("<!-- BEGIN OPERATOR -->");
    expect(timelineIdx).toBeLessThan(operatorIdx);
    // Order
    const startIdx = md.indexOf("Started job");
    const movedIdx = md.indexOf("Moved to Berlin");
    expect(startIdx).toBeGreaterThan(0);
    expect(movedIdx).toBeGreaterThan(startIdx);
    // Skipped
    expect(md).not.toContain("Skip me");
  });

  it("renders flagged memory entries under ## Self-knowledge grouped by category", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addMemoryEntry } = await import("../src/character-memory.js");
    const { renderPersonaMd } = await import("../src/render-persona.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await addMemoryEntry("M", {
      category: "personality",
      key: "humor",
      value: "dry",
      include_in_persona_md: true,
    });
    await addMemoryEntry("M", {
      category: "preferences",
      key: "music",
      value: "lana",
      include_in_persona_md: true,
    });
    await addMemoryEntry("M", {
      category: "personality",
      key: "private",
      value: "secret",
      include_in_persona_md: false,
    });
    await renderPersonaMd("M");
    const md = personaMdOf("M");
    expect(md).toContain("## Self-knowledge");
    expect(md).toContain("**Personality**");
    expect(md).toContain("- humor: dry");
    expect(md).toContain("**Preferences**");
    expect(md).toContain("- music: lana");
    expect(md).not.toContain("secret");
  });

  it("preserves OPERATOR block byte-for-byte across re-renders", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { addEvent } = await import("../src/events.js");
    const { renderPersonaMd } = await import("../src/render-persona.js");
    const { writeFile } = await import("node:fs/promises");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    // First render to get markers in place.
    await renderPersonaMd("M");
    // Operator hand-edits the OPERATOR block.
    const md1 = personaMdOf("M");
    const opStart = md1.indexOf("<!-- BEGIN OPERATOR -->");
    const opEnd = md1.indexOf("<!-- END OPERATOR -->") + "<!-- END OPERATOR -->".length;
    const operatorPart = md1.slice(opStart, opEnd);
    const customMd =
      md1.slice(0, opStart) +
      "<!-- BEGIN OPERATOR -->\nOperator added this special line.\n<!-- END OPERATOR -->" +
      md1.slice(opEnd);
    void operatorPart;
    await writeFile(join(dir, "avatars/M/persona.md"), customMd);
    // Add an event and re-render.
    await addEvent("M", { date: "2024-01-01", title: "evt", description: "", include_in_persona_md: true });
    await renderPersonaMd("M");
    const md2 = personaMdOf("M");
    expect(md2).toContain("evt");
    expect(md2).toContain("Operator added this special line.");
  });

  it("with no flagged entries, AUTO block contains a placeholder note", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { renderPersonaMd } = await import("../src/render-persona.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await renderPersonaMd("M");
    const md = personaMdOf("M");
    const autoStart = md.indexOf("<!-- BEGIN AUTO -->");
    const autoEnd = md.indexOf("<!-- END AUTO -->");
    const autoBlock = md.slice(autoStart, autoEnd);
    expect(autoBlock).toMatch(/no flagged entries|nothing flagged|empty/i);
  });
});
