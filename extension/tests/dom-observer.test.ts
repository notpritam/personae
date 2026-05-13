// extension/tests/dom-observer.test.ts
// TDD tests for the Business Suite MutationObserver-based DM observer.
// Runs under jsdom (vitest environment: jsdom per vite.config.ts).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, beforeEach } from "vitest";
import type { InboundDmMsg } from "@personae/extension-bridge";
import { startObserver } from "../src/content/dom-observer.js";

function loadFixture(name: string): void {
  document.documentElement.innerHTML = readFileSync(join(__dirname, "__fixtures__", name), "utf8");
}

const MARKER = "​"; // zero-width space

function makeOpts(seen: InboundDmMsg[]) {
  return {
    marker: MARKER,
    onInbound: (m: InboundDmMsg) => {
      seen.push(m);
    },
  };
}

function getRegion(): HTMLElement {
  return document.querySelector<HTMLElement>('[role="region"]')!;
}

function makeBubble(id: string, text: string): HTMLElement {
  const wrapper = document.createElement("div");
  const bubble = document.createElement("div");
  bubble.setAttribute("data-message-id", id);
  bubble.textContent = text;
  wrapper.appendChild(bubble);
  return wrapper;
}

function makeOutboundBubble(id: string, text: string): HTMLElement {
  const wrapper = document.createElement("div");
  const inner = document.createElement("div");
  const bubble = document.createElement("div");
  bubble.setAttribute("data-message-id", id);
  bubble.textContent = text;
  inner.appendChild(bubble);
  const status = document.createElement("div");
  status.textContent = "Sent";
  inner.appendChild(status);
  wrapper.appendChild(inner);
  return wrapper;
}

describe("startObserver", () => {
  beforeEach(() => {
    loadFixture("bs-conversation-1.html");
  });

  it("does NOT forward backlog messages on mount", async () => {
    const seen: InboundDmMsg[] = [];
    const stop = startObserver(makeOpts(seen));
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(0);
    stop();
  });

  it("forwards a freshly added inbound bubble", async () => {
    const seen: InboundDmMsg[] = [];
    const stop = startObserver(makeOpts(seen));

    const region = getRegion();
    const node = makeBubble("mid.$new1", "fresh inbound");
    region.appendChild(node);

    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(1);
    expect(seen[0]!.text).toBe("fresh inbound");
    stop();
  });

  it("does NOT forward outbound bubbles", async () => {
    const seen: InboundDmMsg[] = [];
    const stop = startObserver(makeOpts(seen));

    const region = getRegion();
    const node = makeOutboundBubble("mid.$outbound1", "my reply");
    region.appendChild(node);

    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(0);
    stop();
  });

  it("does NOT forward bubbles containing the marker", async () => {
    const seen: InboundDmMsg[] = [];
    const stop = startObserver(makeOpts(seen));

    const region = getRegion();
    const node = makeBubble("mid.$marked1", `echoed${MARKER}`);
    region.appendChild(node);

    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(0);
    stop();
  });

  it("deduplicates same data-message-id", async () => {
    const seen: InboundDmMsg[] = [];
    const stop = startObserver(makeOpts(seen));

    const region = getRegion();
    region.appendChild(makeBubble("mid.$new2", "hello"));
    region.appendChild(makeBubble("mid.$new2", "hello again"));

    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(1);
    stop();
  });

  it("stops forwarding after disconnect", async () => {
    const seen: InboundDmMsg[] = [];
    const stop = startObserver(makeOpts(seen));

    const region = getRegion();
    region.appendChild(makeBubble("mid.$pre1", "before stop"));
    await new Promise((r) => setTimeout(r, 50));
    const countBefore = seen.length;

    stop();

    region.appendChild(makeBubble("mid.$post1", "after stop"));
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toHaveLength(countBefore);
  });

  it("returns a no-op when no conversation root present", () => {
    document.body.innerHTML = "<div></div>";
    const seen: InboundDmMsg[] = [];
    expect(() => {
      const stop = startObserver(makeOpts(seen));
      stop();
    }).not.toThrow();
    expect(seen).toHaveLength(0);
  });
});
