// apps/server/tests/claude-replier.test.ts
// generateReply: prompt composition + non-zero exit + empty stdout handling.

import { describe, it, expect, beforeEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { appendMessage, createPerson, setIdentityDb } from "@personae/persona";
import { generateReply, type ExecFn } from "../src/claude-replier.js";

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
  mkdirSync(join(home, "avatars", "maya"), { recursive: true });
  writeFileSync(join(home, "avatars", "maya", "persona.md"), "# Maya\nVoice: warm, brief.");
  writeFileSync(
    join(home, "avatars", "maya", "voice.md"),
    "- Never use emojis.\n- One short sentence preferred.",
  );
  cleanup = () => rmSync(home, { recursive: true, force: true });
  return cleanup;
});

describe("generateReply", () => {
  it("composes a prompt with persona + voice + tail and returns trimmed stdout", async () => {
    await createPerson("maya", "instagram", "j");
    await appendMessage("maya", "instagram", "j", {
      ts: "2026-05-13T00:00:00Z",
      dir: "in",
      text: "what's up?",
    });

    const seen: { args: string[]; input: string }[] = [];
    const fakeExec: ExecFn = async (_cmd, args, input) => {
      seen.push({ args, input });
      return { code: 0, stdout: "  not much, you?\n", stderr: "" };
    };
    const reply = await generateReply("maya", "instagram", "j", { exec: fakeExec });
    expect(reply).toBe("not much, you?");
    expect(seen[0]!.args).toEqual(["-p", "-"]);
    expect(seen[0]!.input).toMatch(/# Your persona/);
    expect(seen[0]!.input).toMatch(/Maya/);
    expect(seen[0]!.input).toMatch(/# Your voice rules/);
    expect(seen[0]!.input).toMatch(/Never use emojis/);
    expect(seen[0]!.input).toMatch(/them: what's up\?/);
    expect(seen[0]!.input).toMatch(/Output ONLY the reply text/);
  });

  it("uses '(none)' when persona/voice files are absent", async () => {
    await createPerson("ghost", "instagram", "j");
    await appendMessage("ghost", "instagram", "j", { ts: "2026-05-13T00:00:00Z", dir: "in", text: "yo" });
    const seen: { input: string }[] = [];
    const fakeExec: ExecFn = async (_c, _a, input) => {
      seen.push({ input });
      return { code: 0, stdout: "hey", stderr: "" };
    };
    await generateReply("ghost", "instagram", "j", { exec: fakeExec });
    expect(seen[0]!.input).toMatch(/# Your persona\n\(none\)/);
    expect(seen[0]!.input).toMatch(/# Your voice rules\n\(none\)/);
  });

  it("throws on non-zero exit", async () => {
    await createPerson("maya", "instagram", "j");
    await appendMessage("maya", "instagram", "j", { ts: "2026-05-13T00:00:00Z", dir: "in", text: "hi" });
    const fakeExec: ExecFn = async () => ({ code: 1, stdout: "", stderr: "bad token" });
    await expect(generateReply("maya", "instagram", "j", { exec: fakeExec })).rejects.toThrow(
      /claude exit 1.*bad token/,
    );
  });

  it("throws on empty stdout", async () => {
    await createPerson("maya", "instagram", "j");
    await appendMessage("maya", "instagram", "j", { ts: "2026-05-13T00:00:00Z", dir: "in", text: "hi" });
    const fakeExec: ExecFn = async () => ({ code: 0, stdout: "  \n", stderr: "" });
    await expect(generateReply("maya", "instagram", "j", { exec: fakeExec })).rejects.toThrow(/empty reply/);
  });

  it("includes outbound messages in the transcript as 'you:'", async () => {
    await createPerson("maya", "instagram", "j");
    await appendMessage("maya", "instagram", "j", { ts: "2026-05-13T00:00:00Z", dir: "in", text: "first" });
    await appendMessage("maya", "instagram", "j", { ts: "2026-05-13T00:01:00Z", dir: "out", text: "second" });
    await appendMessage("maya", "instagram", "j", { ts: "2026-05-13T00:02:00Z", dir: "in", text: "third" });

    const seen: { input: string }[] = [];
    const fakeExec: ExecFn = async (_c, _a, input) => {
      seen.push({ input });
      return { code: 0, stdout: "ok", stderr: "" };
    };
    await generateReply("maya", "instagram", "j", { exec: fakeExec });
    expect(seen[0]!.input).toMatch(/them: first\nyou: second\nthem: third/);
  });

  it("works for facebook and whatsapp platforms", async () => {
    await createPerson("maya", "facebook", "j");
    await appendMessage("maya", "facebook", "j", { ts: "2026-05-13T00:00:00Z", dir: "in", text: "fb msg" });
    const seen: { input: string }[] = [];
    const fakeExec: ExecFn = async (_c, _a, input) => {
      seen.push({ input });
      return { code: 0, stdout: "ok", stderr: "" };
    };
    await generateReply("maya", "facebook", "j", { exec: fakeExec });
    expect(seen[0]!.input).toMatch(/them: fb msg/);
  });
});
