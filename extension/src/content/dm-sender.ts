// extension/src/content/dm-sender.ts
// Worker-tab on-demand reply sender. Listens for `send_reply` runtime
// messages and types the text into the BS reply composer + clicks Submit.
//
// The composer is a Lexical editor (React-controlled contenteditable) so
// setting .textContent directly doesn't work — React doesn't see the
// change and the Submit button stays disabled. We use document.execCommand
// which dispatches the right InputEvents for Lexical to register.
//
// Returns { ok, reason? } via sendResponse so the background script can
// forward send_result back to the WS server.

import { log } from "../shared/logger.js";
import { scrapeHeader } from "./thread-scraper.js";

const EDITOR_SELECTOR = '[role="textbox"][contenteditable="true"][aria-placeholder*="Reply"]';
const SUBMIT_SELECTOR = '[aria-label="Submit"][role="button"]';

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function findEditor(): HTMLElement | null {
  return document.querySelector<HTMLElement>(EDITOR_SELECTOR);
}

function findSubmit(): HTMLElement | null {
  return document.querySelector<HTMLElement>(SUBMIT_SELECTOR);
}

async function clearEditor(editor: HTMLElement): Promise<void> {
  editor.focus();
  // Lexical respects selectAll + delete via execCommand. The browser
  // dispatches the right beforeinput/input events for React to register.
  document.execCommand("selectAll");
  await sleep(20);
  document.execCommand("delete");
  await sleep(30);
}

async function typeInto(editor: HTMLElement, text: string): Promise<void> {
  editor.focus();
  // insertText fires beforeinput { inputType: 'insertText', data } which
  // Lexical handles natively, so React state updates and the Submit
  // button enables. Plain textContent assignment does NOT.
  document.execCommand("insertText", false, text);
  // Give Lexical a tick to flush state.
  await sleep(80);
}

async function performSend(
  text: string,
  expectedSender: string,
): Promise<{ ok: boolean; reason?: string; sent_to?: string }> {
  if (text.trim().length === 0) return { ok: false, reason: "empty_text" };
  if (expectedSender.trim().length === 0) return { ok: false, reason: "no_expected_sender" };

  // Cross-thread guard — refuse to send unless the conversation currently
  // open in BS matches the recipient the server expects. Prevents sending
  // the reply to the wrong fan if the worker tab navigated away or the
  // operator clicked into a different thread between approval and send.
  const header = scrapeHeader();
  if (header === null) return { ok: false, reason: "no_thread_header" };
  const openName = header.participant_name.trim().toLowerCase();
  const wantName = expectedSender.trim().toLowerCase();
  if (openName !== wantName) {
    log.warn("dm-sender: cross-thread guard tripped", {
      open: header.participant_name,
      expected: expectedSender,
    });
    return {
      ok: false,
      reason: `wrong_thread_open: have='${header.participant_name}' want='${expectedSender}'`,
    };
  }

  const editor = findEditor();
  if (!editor) return { ok: false, reason: "no_editor" };

  await clearEditor(editor);
  await typeInto(editor, text);

  const submit = findSubmit();
  if (!submit) return { ok: false, reason: "no_submit" };

  // Sanity check that the editor now contains our text — if Lexical didn't
  // accept the input, bail before clicking submit (sending blank or partial
  // would be worse than not sending).
  const editorText = editor.textContent ?? "";
  if (!editorText.includes(text.slice(0, Math.min(20, text.length)))) {
    return { ok: false, reason: "editor_text_mismatch" };
  }

  submit.click();
  log.info("dm-sender: clicked Submit", {
    text_preview: text.slice(0, 40),
    sent_to: header.participant_name,
  });

  // Wait for the editor to clear, which is BS's signal that the message
  // was accepted. 3s is generous; UI usually clears within 200-500ms.
  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline) {
    await sleep(150);
    const stillThere = findEditor()?.textContent ?? "";
    if (stillThere.trim().length === 0) return { ok: true, sent_to: header.participant_name };
  }
  // Editor didn't clear — message may or may not have sent. Report unknown
  // so the operator can verify in the next scrape pass.
  return { ok: false, reason: "submit_timeout" };
}

let installed = false;

export function installDmSender(): void {
  if (installed) return;
  installed = true;
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.kind !== "send_reply") return false;
    const text = typeof msg.text === "string" ? msg.text : "";
    const expectedSender = typeof msg.expected_sender === "string" ? msg.expected_sender : "";
    log.info("dm-sender: send_reply received", {
      text_preview: text.slice(0, 40),
      expected_sender: expectedSender,
    });
    performSend(text, expectedSender)
      .then((result) => sendResponse(result))
      .catch((err) => {
        log.warn("dm-sender: performSend threw", err);
        sendResponse({ ok: false, reason: String(err) });
      });
    return true; // async response
  });
  log.info("dm-sender: listener installed");
}
