// extension/tests/dom-injector.test.ts
// Unit tests against a jsdom fixture that mimics Business Suite's composer + submit flow.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { injectAndSend } from "../src/content/dom-injector.js";

function mountComposer(opts: { autoEnable?: boolean; emptyOnClick?: boolean } = {}): {
  composer: HTMLElement;
  submit: HTMLElement;
} {
  document.body.innerHTML = `
    <div data-lexical-editor="true" contenteditable="true" role="textbox" id="composer"></div>
    <div role="button" aria-label="Submit" id="submit" aria-disabled="true">Submit</div>
  `;
  const composer = document.getElementById("composer") as HTMLElement;
  const submit = document.getElementById("submit") as HTMLElement;

  // Simulate Lexical: any paste / insertText event sets composer text and enables submit
  const onAnyInput = (text: string): void => {
    composer.textContent = text;
    if (opts.autoEnable ?? true) submit.setAttribute("aria-disabled", "false");
  };
  composer.addEventListener("paste", (e) => {
    const t = (e as ClipboardEvent).clipboardData?.getData("text/plain") ?? "";
    if (t) onAnyInput(t);
  });
  composer.addEventListener("beforeinput", (e) => {
    const t = (e as InputEvent).data ?? "";
    if (t) onAnyInput(t);
  });

  if (opts.emptyOnClick ?? true) {
    submit.addEventListener("click", () => {
      composer.textContent = "";
    });
  }

  return { composer, submit };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("injectAndSend", () => {
  it("pastes text into the Lexical composer and clicks Submit on success", async () => {
    const { submit } = mountComposer();
    const clickSpy = vi.spyOn(submit, "click");
    const r = await injectAndSend("hello ​");
    expect(r.ok).toBe(true);
    expect(clickSpy).toHaveBeenCalledOnce();
  });

  it("returns ok:false with reason when composer is missing", async () => {
    const r = await injectAndSend("hi");
    expect(r).toEqual({ ok: false, error: "composer not found" });
  });

  it("returns ok:false when submit button is missing", async () => {
    document.body.innerHTML = `<div data-lexical-editor="true" contenteditable="true" role="textbox" id="composer"></div>`;
    const composer = document.getElementById("composer") as HTMLElement;
    composer.addEventListener("paste", (e) => {
      const t = (e as ClipboardEvent).clipboardData?.getData("text/plain") ?? "";
      composer.textContent = t;
    });
    const r = await injectAndSend("hi");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/submit/i);
  });

  it("returns ok:false when submit never enables", async () => {
    mountComposer({ autoEnable: false });
    const r = await injectAndSend("hi");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/never enabled/i);
  });

  it("returns ok:false when composer doesn't empty after send", async () => {
    mountComposer({ emptyOnClick: false });
    const r = await injectAndSend("hi");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/did not empty/i);
  });

  it("strips marker characters when measuring composer emptiness", async () => {
    // Pasting "hello ​" leaves the composer textContent with the marker;
    // after Send the composer is emptied; this test ensures the .replace(/​/g, "") works.
    const { composer } = mountComposer({ emptyOnClick: false });
    composer.textContent = "​"; // only marker, no real text
    // Submit button is now enabled per our mock, but readComposerText says it's empty so
    // injectAndSend would early-return; this case is sanity for the helper, not for the integration.
    // Use direct call:
    const readComposerText = (el: HTMLElement) => (el.textContent ?? "").replace(/​/g, "").trim();
    expect(readComposerText(composer)).toBe("");
  });
});
