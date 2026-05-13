// apps/server/tests/ws-extension-bridge.test.ts
// In-process tests for the WS bridge — drives it with a fake socket; no real TCP needed.

import { describe, it, expect, beforeEach } from "vitest";
import { ExtensionBridge } from "../src/ws/extension-bridge.js";
import { OutboundQueue } from "../src/ws/outbound-queue.js";
import { signEnvelope, generateSecret, type WsMessage } from "@personae/extension-bridge";

class FakeSocket {
  sent: string[] = [];
  closeCode: number | null = null;
  closeReason: string | null = null;
  send(s: string): void {
    this.sent.push(s);
  }
  close(code: number, reason: string): void {
    this.closeCode = code;
    this.closeReason = reason;
  }
  readyState = 1;
}

const SECRET = generateSecret();

function envelope(seq: number, payload: WsMessage) {
  return signEnvelope({ seq, payload }, SECRET);
}

let bridge: ExtensionBridge;
let queue: OutboundQueue;

beforeEach(() => {
  queue = new OutboundQueue();
  bridge = new ExtensionBridge({ secret: SECRET, pairedAvatar: "maya", queue, onInbound: () => {} });
});

describe("ExtensionBridge", () => {
  it("welcomes after a valid hello", () => {
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    bridge.onMessage(
      sock as never,
      JSON.stringify(envelope(1, { type: "hello", client_id: "ext-1", version: "0.0.0" })),
    );
    expect(sock.sent).toHaveLength(1);
    const parsed = JSON.parse(sock.sent[0]!);
    expect(parsed.payload.type).toBe("welcome");
    expect(parsed.payload.paired_avatar).toBe("maya");
  });

  it("closes 4001 on invalid signature", () => {
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    const bad = envelope(1, { type: "hello", client_id: "x", version: "0.0.0" });
    // Flip every hex digit so the sig is never accidentally valid
    bad.sig = bad.sig
      .split("")
      .map((c) => (c === "f" ? "0" : String.fromCharCode(c.charCodeAt(0) + 1)))
      .join("");
    bridge.onMessage(sock as never, JSON.stringify(bad));
    expect(sock.closeCode).toBe(4001);
  });

  it("closes 4001 when first message is not hello", () => {
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    bridge.onMessage(sock as never, JSON.stringify(envelope(1, { type: "ping" })));
    expect(sock.closeCode).toBe(4001);
  });

  it("forwards inbound_dm to onInbound", () => {
    const got: unknown[] = [];
    bridge = new ExtensionBridge({
      secret: SECRET,
      pairedAvatar: "maya",
      queue,
      onInbound: (m) => got.push(m),
    });
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    bridge.onMessage(
      sock as never,
      JSON.stringify(envelope(1, { type: "hello", client_id: "x", version: "0.0.0" })),
    );
    bridge.onMessage(
      sock as never,
      JSON.stringify(
        envelope(2, {
          type: "inbound_dm",
          platform: "instagram",
          thread_url: "u",
          sender_handle: "j",
          sender_display: "J",
          text: "hi",
          marker_present: false,
          occurred_at_ms: 1,
        }),
      ),
    );
    expect(got).toHaveLength(1);
  });

  it("drains queued outbounds on welcome", () => {
    queue.enqueue("maya", {
      type: "outbound_reply",
      platform: "instagram",
      thread_url: "u",
      sender_handle: "j",
      text: "queued",
      marker: "​",
    });
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    bridge.onMessage(
      sock as never,
      JSON.stringify(envelope(1, { type: "hello", client_id: "x", version: "0.0.0" })),
    );
    expect(sock.sent.length).toBe(2);
    const outbound = JSON.parse(sock.sent[1]!);
    expect(outbound.payload.type).toBe("outbound_reply");
    expect(outbound.payload.text).toBe("queued");
  });

  it("pushes a freshly enqueued outbound to a connected client", () => {
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    bridge.onMessage(
      sock as never,
      JSON.stringify(envelope(1, { type: "hello", client_id: "x", version: "0.0.0" })),
    );
    sock.sent.length = 0;
    bridge.pushOutbound({
      type: "outbound_reply",
      platform: "instagram",
      thread_url: "u",
      sender_handle: "j",
      text: "fresh",
      marker: "​",
    });
    expect(sock.sent).toHaveLength(1);
    expect(JSON.parse(sock.sent[0]!).payload.text).toBe("fresh");
  });

  it("queues outbound when no client is connected", () => {
    bridge.pushOutbound({
      type: "outbound_reply",
      platform: "instagram",
      thread_url: "u",
      sender_handle: "j",
      text: "queued",
      marker: "​",
    });
    expect(queue.size("maya")).toBe(1);
  });

  it("isConnected reports connected only after hello", () => {
    const sock = new FakeSocket();
    expect(bridge.isConnected()).toBe(false);
    bridge.onOpen(sock as never);
    expect(bridge.isConnected()).toBe(false);
    bridge.onMessage(
      sock as never,
      JSON.stringify(envelope(1, { type: "hello", client_id: "x", version: "0.0.0" })),
    );
    expect(bridge.isConnected()).toBe(true);
    bridge.onClose();
    expect(bridge.isConnected()).toBe(false);
  });

  it("responds to ping with pong", () => {
    const sock = new FakeSocket();
    bridge.onOpen(sock as never);
    bridge.onMessage(
      sock as never,
      JSON.stringify(envelope(1, { type: "hello", client_id: "x", version: "0.0.0" })),
    );
    sock.sent.length = 0;
    bridge.onMessage(sock as never, JSON.stringify(envelope(2, { type: "ping" })));
    expect(sock.sent).toHaveLength(1);
    expect(JSON.parse(sock.sent[0]!).payload.type).toBe("pong");
  });
});
