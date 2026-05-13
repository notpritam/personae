// extension/src/content/dom-injector.ts
// Types text into Business Suite's Lexical composer and clicks the Submit button.
// Returns true only after the composer empties (confirming send went through Meta's send).

function findComposer(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>(
      '[data-lexical-editor="true"][contenteditable="true"][role="textbox"]',
    ) ?? document.querySelector<HTMLElement>('[contenteditable="true"][role="textbox"]')
  );
}

function findSubmitButton(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>('[aria-label="Submit"][role="button"]') ??
    document.querySelector<HTMLElement>('button[aria-label="Submit"]')
  );
}

async function waitUntil(pred: () => boolean, timeoutMs: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (pred()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return pred();
}

function readComposerText(composer: HTMLElement): string {
  return (composer.textContent ?? "").replace(/​/g, "").trim();
}

async function pasteIntoComposer(composer: HTMLElement, text: string): Promise<void> {
  composer.focus();
  const dt = new DataTransfer();
  dt.setData("text/plain", text);
  const evt = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
  composer.dispatchEvent(evt);
  await new Promise((r) => setTimeout(r, 50));
}

async function fallbackInsertText(composer: HTMLElement, text: string): Promise<void> {
  composer.focus();
  composer.dispatchEvent(
    new InputEvent("beforeinput", {
      bubbles: true,
      cancelable: true,
      inputType: "insertFromPaste",
      data: text,
    }),
  );
  await new Promise((r) => setTimeout(r, 50));
  if (readComposerText(composer).length === 0) {
    // Last resort
    if (typeof document.execCommand === "function") {
      document.execCommand("insertText", false, text);
    } else {
      composer.textContent = text;
      composer.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    }
  }
}

export interface InjectResult {
  ok: boolean;
  error?: string;
}

export async function injectAndSend(textWithMarker: string): Promise<InjectResult> {
  const composer = findComposer();
  if (!composer) return { ok: false, error: "composer not found" };

  await pasteIntoComposer(composer, textWithMarker);
  if (readComposerText(composer).length === 0) {
    await fallbackInsertText(composer, textWithMarker);
  }
  if (readComposerText(composer).length === 0) {
    return { ok: false, error: "could not insert text into composer" };
  }

  const submit = findSubmitButton();
  if (!submit) return { ok: false, error: "submit button not found" };

  const enabled = await waitUntil(
    () => !submit.hasAttribute("disabled") && submit.getAttribute("aria-disabled") !== "true",
    1500,
  );
  if (!enabled) return { ok: false, error: "submit button never enabled" };

  submit.click();

  const emptied = await waitUntil(() => readComposerText(composer).length === 0, 2000);
  if (!emptied) return { ok: false, error: "composer did not empty after send" };

  return { ok: true };
}
