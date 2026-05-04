// packages/persona/tests/people.test.ts
// Tests for per-person record CRUD: facts.md + 4 two-section files (likes/dislikes/boundaries/timeline).

import Database from "better-sqlite3";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Fact, PersonId } from "@personae/types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
let dbPath: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "personae-people-"));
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

const HANDLE = "@user447";
const AVATAR = "M";

async function setupPerson(): Promise<PersonId> {
  const { createAvatar } = await import("../src/repo.js");
  const { createPerson } = await import("../src/identity.js");
  const { createPersonRecord } = await import("../src/people.js");
  await createAvatar({ name: AVATAR, tagline: "x", born: "2024", forbidden_topics: ["x"] });
  const id = await createPerson(AVATAR, "instagram", HANDLE);
  await createPersonRecord(AVATAR, id, HANDLE);
  return id;
}

describe("createPersonRecord", () => {
  it("initializes all 6 files with the expected templates", async () => {
    const id = await setupPerson();
    const personDir = join(dir, "avatars", AVATAR, "people", id);
    expect(existsSync(join(personDir, "identities.json"))).toBe(true);
    expect(existsSync(join(personDir, "facts.md"))).toBe(true);
    expect(existsSync(join(personDir, "likes.md"))).toBe(true);
    expect(existsSync(join(personDir, "dislikes.md"))).toBe(true);
    expect(existsSync(join(personDir, "boundaries.md"))).toBe(true);
    expect(existsSync(join(personDir, "timeline.md"))).toBe(true);

    const facts = await readFile(join(personDir, "facts.md"), "utf8");
    expect(facts).toBe(`<!-- facts.md schema v2 -->\n# Facts — ${HANDLE}\n`);

    const likes = await readFile(join(personDir, "likes.md"), "utf8");
    expect(likes).toContain("<!-- likes.md schema v1 -->");
    expect(likes).toContain(`# Likes — ${HANDLE}`);
    expect(likes).toContain("<!-- BEGIN AUTO -->");
    expect(likes).toContain("_no auto-summarizer findings yet_");
    expect(likes).toContain("<!-- END AUTO -->");
    expect(likes).toContain("<!-- BEGIN OPERATOR -->");
    expect(likes).toContain("<!-- END OPERATOR -->");

    const dislikes = await readFile(join(personDir, "dislikes.md"), "utf8");
    expect(dislikes).toContain("<!-- dislikes.md schema v1 -->");
    expect(dislikes).toContain(`# Dislikes — ${HANDLE}`);

    const boundaries = await readFile(join(personDir, "boundaries.md"), "utf8");
    expect(boundaries).toContain("<!-- boundaries.md schema v1 -->");
    expect(boundaries).toContain(`# Boundaries — ${HANDLE}`);

    const timeline = await readFile(join(personDir, "timeline.md"), "utf8");
    expect(timeline).toContain("<!-- timeline.md schema v1 -->");
    expect(timeline).toContain(`# Timeline — ${HANDLE}`);
  });

  it("is idempotent — does not overwrite existing files", async () => {
    const id = await setupPerson();
    const { editOperatorBlock, createPersonRecord } = await import("../src/people.js");
    await editOperatorBlock(AVATAR, id, "likes", "operator note\n");
    await createPersonRecord(AVATAR, id, HANDLE);
    const likes = await readFile(join(dir, "avatars", AVATAR, "people", id, "likes.md"), "utf8");
    expect(likes).toContain("operator note");
  });
});

describe("readPersonRecord", () => {
  it("returns the full bundle with facts === [] for empty template", async () => {
    const id = await setupPerson();
    const { readPersonRecord } = await import("../src/people.js");
    const rec = await readPersonRecord(AVATAR, id);
    expect(rec.identities_json.length).toBeGreaterThan(0);
    expect(rec.facts_md.length).toBeGreaterThan(0);
    expect(rec.facts).toEqual([]);
    expect(rec.likes_md).toContain("<!-- BEGIN AUTO -->");
    expect(rec.dislikes_md).toContain("<!-- BEGIN AUTO -->");
    expect(rec.boundaries_md).toContain("<!-- BEGIN AUTO -->");
    expect(rec.timeline_md).toContain("<!-- BEGIN AUTO -->");
  });

  it("throws when identities.json is missing", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { readPersonRecord } = await import("../src/people.js");
    const { asPersonId } = await import("@personae/types");
    await createAvatar({ name: AVATAR, tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await expect(readPersonRecord(AVATAR, asPersonId("prs_does_not_exist"))).rejects.toThrow();
  });
});

describe("addFact", () => {
  it("appends to facts.md and re-renders so parseFacts sees one fact", async () => {
    const id = await setupPerson();
    const { addFact } = await import("../src/people.js");
    const { parseFacts } = await import("../src/facts.js");
    const fact: Fact = {
      k: "job",
      v: "software engineer",
      confidence: "stated",
      evidence: "engineer",
      source_msg_id: "operator:1",
      added_at: "2026-05-04T10:00:00Z",
      status: "active",
      confirmations: [],
      mode: "operator-entered",
    };
    await addFact(AVATAR, id, fact);
    const factsMd = await readFile(join(dir, "avatars", AVATAR, "people", id, "facts.md"), "utf8");
    expect(factsMd).toContain("## job");
    expect(factsMd).toContain("**software engineer**");
    expect(factsMd).toContain("[active]");
    const parsed = parseFacts(factsMd);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.k).toBe("job");
    expect(parsed[0]!.v).toBe("software engineer");
    expect(parsed[0]!.mode).toBe("operator-entered");
  });

  it("rejects banlist content", async () => {
    const id = await setupPerson();
    const { addFact } = await import("../src/people.js");
    const fact: Fact = {
      k: "preferences",
      v: "feels lonely at night",
      confidence: "stated",
      evidence: "lonely",
      source_msg_id: "operator:1",
      added_at: "2026-05-04T10:00:00Z",
      status: "active",
      confirmations: [],
      mode: "operator-entered",
    };
    await expect(addFact(AVATAR, id, fact)).rejects.toThrow();
  });
});

describe("updateFactStatus", () => {
  it("marks a fact as superseded with supersededBy and persists", async () => {
    const id = await setupPerson();
    const { addFact, updateFactStatus } = await import("../src/people.js");
    const { parseFacts } = await import("../src/facts.js");
    const fact: Fact = {
      k: "job",
      v: "software engineer",
      confidence: "stated",
      evidence: "engineer",
      source_msg_id: "operator:1",
      added_at: "2026-05-04T10:00:00Z",
      status: "active",
      confirmations: [],
      mode: "operator-entered",
    };
    await addFact(AVATAR, id, fact);
    await updateFactStatus(AVATAR, id, "job:software engineer", "superseded", "operator:2");
    const factsMd = await readFile(join(dir, "avatars", AVATAR, "people", id, "facts.md"), "utf8");
    expect(factsMd).toContain("~~**software engineer**~~");
    expect(factsMd).toContain("[superseded by operator:2]");
    const parsed = parseFacts(factsMd);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.status).toBe("superseded");
    expect(parsed[0]!.superseded_by).toBe("operator:2");
  });
});

describe("editOperatorBlock", () => {
  it("replaces ONLY the operator section, leaving AUTO placeholder intact", async () => {
    const id = await setupPerson();
    const { editOperatorBlock } = await import("../src/people.js");
    await editOperatorBlock(AVATAR, id, "likes", "Operator added text\n");
    const likes = await readFile(join(dir, "avatars", AVATAR, "people", id, "likes.md"), "utf8");
    expect(likes).toContain("_no auto-summarizer findings yet_");
    expect(likes).toContain("<!-- BEGIN OPERATOR -->\nOperator added text\n<!-- END OPERATOR -->");
    expect(likes).toContain("<!-- BEGIN AUTO -->");
    expect(likes).toContain("<!-- END AUTO -->");
  });

  it("preserves the AUTO block byte-for-byte across multiple operator writes", async () => {
    const id = await setupPerson();
    const { editOperatorBlock, appendAutoBlock } = await import("../src/people.js");

    await appendAutoBlock(AVATAR, id, "likes", "auto text 1\n");
    await editOperatorBlock(AVATAR, id, "likes", "operator text\n");
    const likes1 = await readFile(join(dir, "avatars", AVATAR, "people", id, "likes.md"), "utf8");
    expect(likes1).toContain("<!-- BEGIN AUTO -->\nauto text 1\n<!-- END AUTO -->");
    expect(likes1).toContain("<!-- BEGIN OPERATOR -->\noperator text\n<!-- END OPERATOR -->");

    const autoBlockBefore = likes1.slice(
      likes1.indexOf("<!-- BEGIN AUTO -->"),
      likes1.indexOf("<!-- END AUTO -->") + "<!-- END AUTO -->".length,
    );

    await editOperatorBlock(AVATAR, id, "likes", "operator text 2\n");
    const likes2 = await readFile(join(dir, "avatars", AVATAR, "people", id, "likes.md"), "utf8");
    const autoBlockAfter = likes2.slice(
      likes2.indexOf("<!-- BEGIN AUTO -->"),
      likes2.indexOf("<!-- END AUTO -->") + "<!-- END AUTO -->".length,
    );
    expect(autoBlockAfter).toBe(autoBlockBefore);
    expect(likes2).toContain("<!-- BEGIN OPERATOR -->\noperator text 2\n<!-- END OPERATOR -->");
  });
});

describe("appendAutoBlock", () => {
  it("preserves the OPERATOR block byte-for-byte across multiple auto writes", async () => {
    const id = await setupPerson();
    const { editOperatorBlock, appendAutoBlock } = await import("../src/people.js");

    await editOperatorBlock(AVATAR, id, "boundaries", "operator content\n");
    await appendAutoBlock(AVATAR, id, "boundaries", "auto v1\n");
    const b1 = await readFile(join(dir, "avatars", AVATAR, "people", id, "boundaries.md"), "utf8");
    expect(b1).toContain("<!-- BEGIN OPERATOR -->\noperator content\n<!-- END OPERATOR -->");
    expect(b1).toContain("<!-- BEGIN AUTO -->\nauto v1\n<!-- END AUTO -->");

    const operatorBefore = b1.slice(
      b1.indexOf("<!-- BEGIN OPERATOR -->"),
      b1.indexOf("<!-- END OPERATOR -->") + "<!-- END OPERATOR -->".length,
    );

    await appendAutoBlock(AVATAR, id, "boundaries", "auto v2\n");
    const b2 = await readFile(join(dir, "avatars", AVATAR, "people", id, "boundaries.md"), "utf8");
    const operatorAfter = b2.slice(
      b2.indexOf("<!-- BEGIN OPERATOR -->"),
      b2.indexOf("<!-- END OPERATOR -->") + "<!-- END OPERATOR -->".length,
    );
    expect(operatorAfter).toBe(operatorBefore);
    expect(b2).toContain("<!-- BEGIN AUTO -->\nauto v2\n<!-- END AUTO -->");
  });
});

describe("readTwoSection", () => {
  it("returns the empty template when the file is missing", async () => {
    const id = await setupPerson();
    const { readTwoSection } = await import("../src/people.js");
    // Delete the likes file to simulate it being missing.
    await unlink(join(dir, "avatars", AVATAR, "people", id, "likes.md"));
    const content = await readTwoSection(AVATAR, id, "likes");
    expect(content).toContain("<!-- likes.md schema v1 -->");
    expect(content).toContain(`# Likes — ${HANDLE}`);
    expect(content).toContain("<!-- BEGIN AUTO -->");
    expect(content).toContain("_no auto-summarizer findings yet_");
    expect(content).toContain("<!-- END AUTO -->");
    expect(content).toContain("<!-- BEGIN OPERATOR -->");
    expect(content).toContain("<!-- END OPERATOR -->");
  });

  // Avoid unused-imports lint when only used inside another test:
  it("can read an existing file's content unchanged", async () => {
    const id = await setupPerson();
    const { readTwoSection } = await import("../src/people.js");
    const filePath = join(dir, "avatars", AVATAR, "people", id, "likes.md");
    const onDisk = await readFile(filePath, "utf8");
    const viaApi = await readTwoSection(AVATAR, id, "likes");
    expect(viaApi).toBe(onDisk);
    // Ensure writeFile is referenced so the import is used.
    void writeFile;
  });
});
