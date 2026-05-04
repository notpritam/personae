// packages/persona/tests/platform-thread.test.ts
// Tests for per-(platform, handle) chat.jsonl + state.json CRUD.

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "personae-thread-"));
  process.env.PERSONAE_HOME = dir;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  delete process.env.PERSONAE_HOME;
});

describe("platform-thread", () => {
  it("readChatTail returns [] when chat.jsonl missing", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { readChatTail } = await import("../src/platform-thread.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const tail = await readChatTail("M", "instagram", "alice");
    expect(tail).toEqual([]);
  });

  it("appendMessage writes a row to chat.jsonl", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { appendMessage, readChatTail } = await import("../src/platform-thread.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const ts = "2026-05-04T10:00:00.000Z";
    await appendMessage("M", "instagram", "alice", {
      ts,
      dir: "in",
      text: "hi there",
      via: "instagram",
      draft_id: "drf_123",
    });
    const tail = await readChatTail("M", "instagram", "alice");
    expect(tail).toHaveLength(1);
    expect(tail[0]).toEqual({
      ts,
      dir: "in",
      text: "hi there",
      via: "instagram",
      draft_id: "drf_123",
    });
  });

  it("appendMessage bumps msg_count and updates last_seen on state.json", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { appendMessage, readPlatformState } = await import("../src/platform-thread.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const ts1 = "2026-05-04T10:00:00.000Z";
    const ts2 = "2026-05-04T10:05:00.000Z";
    await appendMessage("M", "instagram", "alice", { ts: ts1, dir: "in", text: "hello" });
    await appendMessage("M", "instagram", "alice", { ts: ts2, dir: "out", text: "hey" });
    const state = await readPlatformState("M", "instagram", "alice");
    expect(state.msg_count).toBe(2);
    expect(state.last_seen).toBe(ts2);
    expect(state.current_mood).toBeNull();
    expect(state.last_topic).toBeNull();
    expect(state.schema_version).toBe(1);
  });

  it("readChatTail respects the n parameter", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { appendMessage, readChatTail } = await import("../src/platform-thread.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    for (let i = 0; i < 5; i++) {
      await appendMessage("M", "telegram", "bob", {
        ts: `2026-05-04T10:0${i}:00.000Z`,
        dir: "in",
        text: `msg-${i}`,
      });
    }
    const tail = await readChatTail("M", "telegram", "bob", 3);
    expect(tail).toHaveLength(3);
    expect(tail.map((m) => m.text)).toEqual(["msg-2", "msg-3", "msg-4"]);
  });

  it("readPlatformState returns defaults when state.json missing", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { readPlatformState } = await import("../src/platform-thread.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const state = await readPlatformState("M", "instagram", "ghost");
    expect(state).toEqual({
      schema_version: 1,
      last_seen: null,
      msg_count: 0,
      current_mood: null,
      last_topic: null,
    });
  });

  it("updatePlatformState patches current_mood and last_topic without touching msg_count", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { appendMessage, readPlatformState, updatePlatformState } =
      await import("../src/platform-thread.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    const ts1 = "2026-05-04T10:00:00.000Z";
    const ts2 = "2026-05-04T10:05:00.000Z";
    await appendMessage("M", "instagram", "alice", { ts: ts1, dir: "in", text: "hello" });
    await appendMessage("M", "instagram", "alice", { ts: ts2, dir: "out", text: "hey" });
    const before = await readPlatformState("M", "instagram", "alice");
    expect(before.msg_count).toBe(2);
    expect(before.last_seen).toBe(ts2);
    const next = await updatePlatformState("M", "instagram", "alice", {
      current_mood: "happy",
      last_topic: "weather",
    });
    expect(next.current_mood).toBe("happy");
    expect(next.last_topic).toBe("weather");
    expect(next.msg_count).toBe(2);
    expect(next.last_seen).toBe(ts2);
    const after = await readPlatformState("M", "instagram", "alice");
    expect(after.msg_count).toBe(2);
    expect(after.last_seen).toBe(ts2);
    expect(after.current_mood).toBe("happy");
    expect(after.last_topic).toBe("weather");
  });

  it("appendMessage defaults via to the platform argument when omitted", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { appendMessage, readChatTail } = await import("../src/platform-thread.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await appendMessage("M", "telegram", "bob", {
      ts: "2026-05-04T10:00:00.000Z",
      dir: "in",
      text: "no via",
    });
    const tail = await readChatTail("M", "telegram", "bob");
    expect(tail).toHaveLength(1);
    expect(tail[0]?.via).toBe("telegram");
  });

  it("handles with slashes are sanitized in directory path", async () => {
    const { createAvatar } = await import("../src/repo.js");
    const { appendMessage, readChatTail } = await import("../src/platform-thread.js");
    await createAvatar({ name: "M", tagline: "x", born: "2024", forbidden_topics: ["x"] });
    await appendMessage("M", "instagram", "with/slash", {
      ts: "2026-05-04T10:00:00.000Z",
      dir: "in",
      text: "hello",
    });
    const expectedFile = join(dir, "avatars", "M", "platforms", "instagram", "with_slash", "chat.jsonl");
    expect(existsSync(expectedFile)).toBe(true);
    const tail = await readChatTail("M", "instagram", "with/slash");
    expect(tail).toHaveLength(1);
    expect(tail[0]?.text).toBe("hello");
  });
});
