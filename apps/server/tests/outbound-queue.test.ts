// apps/server/tests/outbound-queue.test.ts
// Per-avatar FIFO of pending outbound_reply messages.

import { describe, it, expect } from "vitest";
import { OutboundQueue } from "../src/ws/outbound-queue.js";

const msg = (handle: string, text: string) => ({
  type: "outbound_reply" as const,
  platform: "instagram" as const,
  thread_url: "https://x",
  sender_handle: handle,
  text,
  marker: "​",
});

describe("OutboundQueue", () => {
  it("enqueues per-avatar and drains in FIFO order", () => {
    const q = new OutboundQueue();
    q.enqueue("maya", msg("a", "1"));
    q.enqueue("maya", msg("b", "2"));
    expect(q.drain("maya").map((m) => (m.type === "outbound_reply" ? m.text : null))).toEqual(["1", "2"]);
    expect(q.drain("maya")).toEqual([]);
  });

  it("isolates per-avatar", () => {
    const q = new OutboundQueue();
    q.enqueue("maya", msg("a", "1"));
    q.enqueue("ramon", msg("a", "2"));
    expect(q.drain("ramon").map((m) => (m.type === "outbound_reply" ? m.text : null))).toEqual(["2"]);
    expect(q.drain("maya").map((m) => (m.type === "outbound_reply" ? m.text : null))).toEqual(["1"]);
  });

  it("size() returns current length", () => {
    const q = new OutboundQueue();
    expect(q.size("maya")).toBe(0);
    q.enqueue("maya", msg("a", "1"));
    q.enqueue("maya", msg("b", "2"));
    expect(q.size("maya")).toBe(2);
    q.drain("maya");
    expect(q.size("maya")).toBe(0);
  });
});
