// apps/server/tests/fan-summarizer.test.ts
// extractFacts + refreshContext: prompt composition and output handling via injected exec.

import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import {
  appendMessage,
  createPerson,
  parseFacts,
  personFactsPath,
  setIdentityDb,
  upsertProfile,
  writeNotes,
} from "@personae/persona";
import { asPersonId } from "@personae/types";
import { extractFacts, refreshContext, readContext, type ExecFn } from "../src/fan-summarizer.js";

let cleanup: () => void;
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "pn-"));
  process.env.PERSONAE_HOME = home;
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE identity_index (avatar_id TEXT, platform TEXT, handle TEXT, person_id TEXT, linked_at TEXT, PRIMARY KEY (avatar_id, platform, handle));
    CREATE TABLE fan_index (avatar_id TEXT, person_id TEXT, msg_count INTEGER, last_seen TEXT, PRIMARY KEY (avatar_id, person_id));
  `);
  setIdentityDb(db);
  cleanup = () => rmSync(home, { recursive: true, force: true });
  return cleanup;
});

describe("extractFacts", () => {
  it("appends parsed facts to facts.md, filtering banlist and duplicates", async () => {
    const personId = await createPerson("maya", "instagram", "j");
    await upsertProfile("maya", personId, { display_name: "J", last_seen_ts: "2026-05-13T00:00:00Z" });
    await appendMessage("maya", "instagram", "j", {
      ts: "2026-05-13T00:00:00Z",
      dir: "in",
      text: "i'm a dentist in seattle, also have two cats",
    });

    const seen: { input: string }[] = [];
    const fakeExec: ExecFn = async (_c, _a, input) => {
      seen.push({ input });
      return {
        code: 0,
        stdout: [
          "job | dentist | stated | i'm a dentist in seattle",
          "location | seattle | stated | i'm a dentist in seattle",
          "pets | two cats | stated | also have two cats",
          // banlist — should be filtered
          "preferences | lonely person | inferred | n/a",
          // garbage line — should be skipped
          "bogus line",
        ].join("\n"),
        stderr: "",
      };
    };

    const result = await extractFacts("maya", personId, { exec: fakeExec });
    expect(result.appended).toBe(3);
    const md = await readFile(personFactsPath("maya", personId), "utf8");
    const facts = parseFacts(md);
    expect(facts.length).toBe(3);
    expect(facts.map((f) => f.k).sort()).toEqual(["job", "location", "pets"]);
    expect(seen[0]!.input).toMatch(/PERSON: J/);
    expect(seen[0]!.input).toMatch(/them: i'm a dentist/);
  });

  it("returns appended:0 when extractor returns empty stdout", async () => {
    const personId = await createPerson("maya", "instagram", "k");
    await upsertProfile("maya", personId, { display_name: "K", last_seen_ts: "2026-05-13T00:00:00Z" });
    await appendMessage("maya", "instagram", "k", {
      ts: "2026-05-13T00:00:00Z",
      dir: "in",
      text: "hi",
    });
    const fakeExec: ExecFn = async () => ({ code: 0, stdout: "", stderr: "" });
    const result = await extractFacts("maya", personId, { exec: fakeExec });
    expect(result.appended).toBe(0);
  });

  it("throws on non-zero exit", async () => {
    const personId = await createPerson("maya", "instagram", "k");
    await upsertProfile("maya", personId, { display_name: "K", last_seen_ts: "2026-05-13T00:00:00Z" });
    const fakeExec: ExecFn = async () => ({ code: 1, stdout: "", stderr: "boom" });
    await expect(extractFacts("maya", personId, { exec: fakeExec })).rejects.toThrow(/boom/);
  });

  it("dedups against existing facts on re-run", async () => {
    const personId = await createPerson("maya", "instagram", "j");
    await upsertProfile("maya", personId, { display_name: "J", last_seen_ts: "2026-05-13T00:00:00Z" });
    await appendMessage("maya", "instagram", "j", {
      ts: "2026-05-13T00:00:00Z",
      dir: "in",
      text: "i'm a dentist",
    });
    const fakeExec: ExecFn = async () => ({
      code: 0,
      stdout: "job | dentist | stated | i'm a dentist\n",
      stderr: "",
    });
    const r1 = await extractFacts("maya", personId, { exec: fakeExec });
    expect(r1.appended).toBe(1);
    const r2 = await extractFacts("maya", personId, { exec: fakeExec });
    expect(r2.appended).toBe(0);
  });
});

describe("refreshContext", () => {
  it("writes claude stdout to context.md", async () => {
    const personId = await createPerson("maya", "instagram", "j");
    await upsertProfile("maya", personId, { display_name: "J", last_seen_ts: "2026-05-13T00:00:00Z" });
    await appendMessage("maya", "instagram", "j", {
      ts: "2026-05-13T00:00:00Z",
      dir: "in",
      text: "yo",
    });
    await writeNotes("maya", asPersonId(personId), "operator-only scratch");

    const seen: { input: string }[] = [];
    const fakeExec: ExecFn = async (_c, _a, input) => {
      seen.push({ input });
      return { code: 0, stdout: "# Context — J\n\nThey're chill.\n", stderr: "" };
    };
    const r = await refreshContext("maya", personId, { exec: fakeExec });
    expect(r.length).toBeGreaterThan(0);
    const body = await readContext("maya", personId);
    expect(body).toMatch(/# Context — J/);
    expect(seen[0]!.input).toMatch(/OPERATOR NOTES:\noperator-only scratch/);
  });

  it("throws on empty stdout", async () => {
    const personId = await createPerson("maya", "instagram", "j");
    await upsertProfile("maya", personId, { display_name: "J", last_seen_ts: "2026-05-13T00:00:00Z" });
    const fakeExec: ExecFn = async () => ({ code: 0, stdout: "   \n", stderr: "" });
    await expect(refreshContext("maya", personId, { exec: fakeExec })).rejects.toThrow(/empty context/);
  });
});
