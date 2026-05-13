// extension/tests/selectors.test.ts
// TDD tests for the Business Suite DOM selector helpers. Runs under jsdom.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, beforeEach } from "vitest";
import {
  findConversationRoot,
  detectChannel,
  findMessageRegion,
  findMessageBubbles,
  getMessageId,
  isOutbound,
  extractMessageText,
  readContactDisplay,
} from "../src/content/selectors.js";

function loadFixture(name: string): void {
  document.documentElement.innerHTML = readFileSync(join(__dirname, "__fixtures__", name), "utf8");
}

const INBOUND_ID = "mid.$cAEAr0le0iaukUGUnWWeHx_cTP0lr";
const OUTBOUND_ID = "mid.$cAEAr0le0iaukUU5hMmeIAkWb6Y6z";

describe("selectors (bs-conversation-1.html fixture)", () => {
  beforeEach(() => {
    loadFixture("bs-conversation-1.html");
  });

  it("findConversationRoot returns the BizP13NInboxIGDirectDetailView pagelet", () => {
    const root = findConversationRoot();
    expect(root).not.toBeNull();
    expect(root!.getAttribute("data-pagelet")).toBe("BizP13NInboxIGDirectDetailView");
  });

  it("detectChannel returns 'instagram' for the IG pagelet", () => {
    const root = findConversationRoot()!;
    expect(detectChannel(root)).toBe("instagram");
  });

  it("findMessageRegion returns the role=region element", () => {
    const root = findConversationRoot()!;
    const region = findMessageRegion(root);
    expect(region).not.toBeNull();
    expect(region!.getAttribute("role")).toBe("region");
    expect(region!.getAttribute("aria-label")).toContain("Message list");
  });

  it("findMessageBubbles returns both fixture message bubbles", () => {
    const root = findConversationRoot()!;
    const region = findMessageRegion(root)!;
    const bubbles = findMessageBubbles(region);
    const ids = bubbles.map((b) => b.getAttribute("data-message-id"));
    expect(ids).toContain(INBOUND_ID);
    expect(ids).toContain(OUTBOUND_ID);
    expect(bubbles).toHaveLength(2);
  });

  it("getMessageId returns the full id for a bubble", () => {
    const bubble = document.querySelector<HTMLElement>(`[data-message-id="${INBOUND_ID}"]`)!;
    expect(getMessageId(bubble)).toBe(INBOUND_ID);
  });

  it("getMessageId returns null for an element without the attribute", () => {
    const el = document.createElement("div");
    expect(getMessageId(el)).toBeNull();
  });

  it("getMessageId returns null for an attribute that does not start with mid.$", () => {
    const el = document.createElement("div");
    el.setAttribute("data-message-id", "abc123");
    expect(getMessageId(el)).toBeNull();
  });

  it("isOutbound returns true for the outbound 'Hey 👋' bubble (has Sent sibling)", () => {
    const bubble = document.querySelector<HTMLElement>(`[data-message-id="${OUTBOUND_ID}"]`)!;
    expect(isOutbound(bubble)).toBe(true);
  });

  it("isOutbound returns false for the inbound reel-share bubble (no Sent/Delivered/Seen sibling)", () => {
    const bubble = document.querySelector<HTMLElement>(`[data-message-id="${INBOUND_ID}"]`)!;
    expect(isOutbound(bubble)).toBe(false);
  });

  it("extractMessageText returns the URL for the inbound reel-share bubble", () => {
    const bubble = document.querySelector<HTMLElement>(`[data-message-id="${INBOUND_ID}"]`)!;
    expect(extractMessageText(bubble)).toBe(
      "https://www.instagram.com/reel/DYHhSsmxK9c/?igsh=eDF5dWFxdHl4ejdo",
    );
  });

  it("extractMessageText returns 'Hey 👋' for the outbound bubble (emoji alt text)", () => {
    const bubble = document.querySelector<HTMLElement>(`[data-message-id="${OUTBOUND_ID}"]`)!;
    expect(extractMessageText(bubble)).toBe("Hey 👋");
  });

  it("readContactDisplay returns Gerald O'Gorman", () => {
    expect(readContactDisplay()).toBe("Gerald O'Gorman");
  });
});
