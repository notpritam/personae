// apps/server/tests/ig-handler.test.ts
// processInboundDM: resolves identity, appends inbound message to per-platform chat.jsonl.

import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { setIdentityDb, resolveIdentity, readChatTail } from "@personae/persona";
import { processInboundDM } from "../src/ig-handler.js";

let cleanup: () => void;

beforeEach(() => {
  const home = mkdtempSync(join(tmpdir(), "pn-"));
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

describe("processInboundDM", () => {
  it("creates person on first message and appends inbound to chat.jsonl", async () => {
    await processInboundDM("maya", {
      type: "inbound_dm",
      platform: "instagram",
      thread_url: "https://x",
      sender_handle: "janedoe",
      sender_display: "Jane",
      text: "hi maya",
      marker_present: false,
      occurred_at_ms: 1715000000000,
    });

    const pid = await resolveIdentity("maya", "instagram", "janedoe");
    expect(pid).not.toBeNull();

    const tail = await readChatTail("maya", "instagram", "janedoe", 10);
    expect(tail.map((m) => m.text)).toEqual(["hi maya"]);
    const first = tail[0];
    expect(first).toBeDefined();
    expect(first!.dir).toBe("in");
    expect(first!.ts).toBe("2024-05-06T12:53:20.000Z"); // new Date(1715000000000).toISOString()
  });

  it("reuses existing person on second message from same sender", async () => {
    const dm = (text: string, ts: number) => ({
      type: "inbound_dm" as const,
      platform: "instagram" as const,
      thread_url: "u",
      sender_handle: "j",
      sender_display: "J",
      text,
      marker_present: false,
      occurred_at_ms: ts,
    });
    await processInboundDM("maya", dm("a", 1));
    const pid1 = await resolveIdentity("maya", "instagram", "j");
    await processInboundDM("maya", dm("b", 2));
    const pid2 = await resolveIdentity("maya", "instagram", "j");
    expect(pid1).toEqual(pid2);

    const tail = await readChatTail("maya", "instagram", "j", 10);
    expect(tail.map((m) => m.text)).toEqual(["a", "b"]);
  });

  it("isolates per-platform: same handle on FB vs IG creates two persons", async () => {
    const baseDm = {
      type: "inbound_dm" as const,
      thread_url: "u",
      sender_handle: "shared",
      sender_display: "S",
      text: "hi",
      marker_present: false,
      occurred_at_ms: 1,
    };
    await processInboundDM("maya", { ...baseDm, platform: "instagram" });
    await processInboundDM("maya", { ...baseDm, platform: "facebook" });

    const igPid = await resolveIdentity("maya", "instagram", "shared");
    const fbPid = await resolveIdentity("maya", "facebook", "shared");
    expect(igPid).not.toBeNull();
    expect(fbPid).not.toBeNull();
    expect(igPid).not.toEqual(fbPid);
  });

  it("handles whatsapp platform end-to-end", async () => {
    await processInboundDM("maya", {
      type: "inbound_dm",
      platform: "whatsapp",
      thread_url: "u",
      sender_handle: "+12345550100",
      sender_display: "Friend",
      text: "yo",
      marker_present: false,
      occurred_at_ms: 1,
    });
    const tail = await readChatTail("maya", "whatsapp", "+12345550100", 10);
    expect(tail.map((m) => m.text)).toEqual(["yo"]);
  });
});
