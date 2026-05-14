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
import { sleep } from "../shared/dom.js";
import { scrapeHeader } from "./thread-scraper.js";

const EDITOR_SELECTOR = '[role="textbox"][contenteditable="true"][aria-placeholder*="Reply"]';
const SUBMIT_SELECTOR = '[aria-label="Submit"][role="button"]';
// "Move to Done" is the green tick in the BS detail-view header that
// archives the conversation. data-surface ends with header_done_button.
const DONE_BUTTON_SELECTOR = '[data-surface$="header_done_button"][role="button"]';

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

function checkOpenThread(expectedSender: string):
  | {
      ok: true;
      participant: string;
    }
  | {
      ok: false;
      reason: string;
    } {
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
  return { ok: true, participant: header.participant_name };
}

// Types a single message into the open thread's editor and clicks Submit.
// Polls until the editor clears (BS's signal that the send was accepted)
// or 3s passes. Caller is responsible for checkOpenThread before invoking.
async function typeAndSubmit(text: string): Promise<{ ok: boolean; reason?: string }> {
  if (text.trim().length === 0) return { ok: false, reason: "empty_text" };
  const editor = findEditor();
  if (!editor) return { ok: false, reason: "no_editor" };

  await clearEditor(editor);
  await typeInto(editor, text);

  const submit = findSubmit();
  if (!submit) return { ok: false, reason: "no_submit" };

  const editorText = editor.textContent ?? "";
  if (!editorText.includes(text.slice(0, Math.min(20, text.length)))) {
    return { ok: false, reason: "editor_text_mismatch" };
  }

  submit.click();
  log.info("dm-sender: clicked Submit", { text_preview: text.slice(0, 40) });

  const deadline = Date.now() + 3_000;
  while (Date.now() < deadline) {
    await sleep(150);
    const stillThere = findEditor()?.textContent ?? "";
    if (stillThere.trim().length === 0) return { ok: true };
  }
  return { ok: false, reason: "submit_timeout" };
}

// Picks a randomised delay between two messages in a burst. Tighter than
// realistic-human typing on purpose — we don't want bursts to take too long
// when the operator is waiting on the next inbound. 1.2-2.8s feels like
// "typing fragments back-to-back" without dragging the UX.
function burstDelayMs(): number {
  return 1200 + Math.floor(Math.random() * 1600);
}

async function clickDoneIfPresent(): Promise<boolean> {
  // Run after a brief settle delay — BS sometimes re-renders the detail
  // header just after a successful submit.
  await sleep(800);
  const btn = document.querySelector<HTMLElement>(DONE_BUTTON_SELECTOR);
  if (!btn) {
    log.warn("dm-sender: mark_done requested but Move-to-Done button not found");
    return false;
  }
  btn.click();
  log.info("dm-sender: clicked Move to Done");
  return true;
}

async function performSend(
  payload: { text: string; messages?: string[]; mark_done?: boolean },
  expectedSender: string,
): Promise<{
  ok: boolean;
  reason?: string;
  sent_to?: string;
  sent_count?: number;
  mark_done_clicked?: boolean;
}> {
  if (expectedSender.trim().length === 0) return { ok: false, reason: "no_expected_sender" };

  // Pick the actual send sequence. Single-message payloads stay on the
  // cheap path (one type-and-submit); multi-message bursts iterate with a
  // re-check of the cross-thread guard before each send so a tab switch
  // mid-burst aborts cleanly with a partial-count.
  const sequence: string[] =
    Array.isArray(payload.messages) && payload.messages.length > 1 ? payload.messages : [payload.text];
  // Array.every returns true for an empty array, so this single check covers
  // both "no fragments" and "fragments are all whitespace".
  if (sequence.every((s) => s.trim().length === 0)) {
    return { ok: false, reason: "empty_payload" };
  }

  let sentCount = 0;
  let participant = "";
  for (let i = 0; i < sequence.length; i++) {
    const guard = checkOpenThread(expectedSender);
    if (!guard.ok) {
      return {
        ok: false,
        reason: `${guard.reason} (sent ${sentCount}/${sequence.length})`,
        sent_count: sentCount,
      };
    }
    participant = guard.participant;

    const result = await typeAndSubmit(sequence[i]!);
    if (!result.ok) {
      return {
        ok: false,
        reason: `${result.reason ?? "send_failed"} (sent ${sentCount}/${sequence.length})`,
        sent_count: sentCount,
      };
    }
    sentCount++;

    // Inter-message pause, only if more to come.
    if (i < sequence.length - 1) {
      const wait = burstDelayMs();
      log.info("dm-sender: burst pause", { idx: i + 1, of: sequence.length, wait_ms: wait });
      await sleep(wait);
    }
  }

  let markDoneClicked = false;
  if (payload.mark_done === true) {
    markDoneClicked = await clickDoneIfPresent();
  }

  return {
    ok: true,
    sent_to: participant,
    sent_count: sentCount,
    ...(payload.mark_done === true ? { mark_done_clicked: markDoneClicked } : {}),
  };
}

let installed = false;

export function installDmSender(): void {
  if (installed) return;
  installed = true;
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.kind !== "send_reply") return false;
    const text = typeof msg.text === "string" ? msg.text : "";
    const expectedSender = typeof msg.expected_sender === "string" ? msg.expected_sender : "";
    const messages = Array.isArray(msg.messages)
      ? (msg.messages.filter((m: unknown) => typeof m === "string") as string[])
      : undefined;
    const markDone = msg.mark_done === true;
    log.info("dm-sender: send_reply received", {
      text_preview: text.slice(0, 40),
      expected_sender: expectedSender,
      burst_count: messages?.length ?? 1,
      mark_done: markDone,
    });
    performSend(
      {
        text,
        ...(messages !== undefined ? { messages } : {}),
        ...(markDone ? { mark_done: true } : {}),
      },
      expectedSender,
    )
      .then((result) => sendResponse(result))
      .catch((err) => {
        log.warn("dm-sender: performSend threw", err);
        sendResponse({ ok: false, reason: String(err) });
      });
    return true; // async response
  });
  log.info("dm-sender: listener installed");
}
