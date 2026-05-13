// packages/extension-bridge/tests/messages.test.ts
// Schema validation tests for the WS wire protocol.

import { describe, it, expect } from "vitest";
import { parseMessage } from "../src/messages.js";

describe("parseMessage", () => {
  it("parses an inbound_dm (instagram)", () => {
    const ok = parseMessage({
      type: "inbound_dm",
      platform: "instagram",
      thread_url: "https://www.business.facebook.com/latest/inbox/all/?selected_item_id=123",
      sender_handle: "janedoe",
      sender_display: "Jane Doe",
      text: "hi maya",
      marker_present: false,
      occurred_at_ms: 1715000000000,
    });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.type).toBe("inbound_dm");
  });

  it("parses inbound_dm for facebook and whatsapp", () => {
    for (const platform of ["facebook", "whatsapp"] as const) {
      const r = parseMessage({
        type: "inbound_dm",
        platform,
        thread_url: "u",
        sender_handle: "s",
        sender_display: "S",
        text: "t",
        marker_present: false,
        occurred_at_ms: 1,
      });
      expect(r.success, `expected ${platform} to parse`).toBe(true);
    }
  });

  it("parses outbound_reply", () => {
    const ok = parseMessage({
      type: "outbound_reply",
      platform: "instagram",
      thread_url: "u",
      sender_handle: "janedoe",
      text: "hi back",
      marker: "​",
    });
    expect(ok.success).toBe(true);
  });

  it("parses hello / welcome / ping / pong / send_result", () => {
    expect(parseMessage({ type: "hello", client_id: "ext-1", version: "0.0.0" }).success).toBe(true);
    expect(parseMessage({ type: "welcome", server_version: "0.0.0", paired_avatar: "maya" }).success).toBe(
      true,
    );
    expect(parseMessage({ type: "ping" }).success).toBe(true);
    expect(parseMessage({ type: "pong" }).success).toBe(true);
    expect(
      parseMessage({ type: "send_result", platform: "instagram", sender_handle: "j", ok: true }).success,
    ).toBe(true);
    expect(
      parseMessage({
        type: "send_result",
        platform: "facebook",
        sender_handle: "j",
        ok: false,
        error: "rate limit",
      }).success,
    ).toBe(true);
  });

  it("rejects unknown type", () => {
    expect(parseMessage({ type: "something_else" }).success).toBe(false);
  });

  it("rejects malformed inbound_dm (missing text)", () => {
    expect(
      parseMessage({
        type: "inbound_dm",
        platform: "instagram",
        thread_url: "x",
        sender_handle: "j",
        sender_display: "J",
        marker_present: false,
        occurred_at_ms: 1,
      }).success,
    ).toBe(false);
  });

  it("rejects unsupported platform", () => {
    expect(
      parseMessage({
        type: "inbound_dm",
        platform: "telegram",
        thread_url: "x",
        sender_handle: "j",
        sender_display: "J",
        text: "t",
        marker_present: false,
        occurred_at_ms: 1,
      }).success,
    ).toBe(false);
  });

  it("rejects outbound_reply with empty text", () => {
    expect(
      parseMessage({
        type: "outbound_reply",
        platform: "instagram",
        thread_url: "u",
        sender_handle: "j",
        text: "",
        marker: "x",
      }).success,
    ).toBe(false);
  });

  it("rejects outbound_reply with > 2000 char text", () => {
    expect(
      parseMessage({
        type: "outbound_reply",
        platform: "instagram",
        thread_url: "u",
        sender_handle: "j",
        text: "x".repeat(2001),
        marker: "x",
      }).success,
    ).toBe(false);
  });
});
