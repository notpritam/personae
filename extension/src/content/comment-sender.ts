// extension/src/content/comment-sender.ts
// Runs in the comments-inbox monitor tab (.../latest/inbox/instagram?...).
// Handles operator-approved comment replies pushed from the server:
//   1. Navigate the SPA so selected_item_id matches the target post
//   2. Find the right comment row by (commenter_handle, comment_utime)
//   3. Click that row's "Reply" link — BS auto-fills "@handle " in the
//      composer textarea and shows a "Replying to @handle" banner
//   4. Append our reply text AFTER the @-mention via execCommand insertText
//   5. Click the composer's Submit button
//   6. Poll for the textarea to clear → success signal
//   7. Multi-message bursts: repeat steps 3-6 per fragment with a
//      jittered 1.2-2.8s delay between sends
//
// Reports back via send_result so the server marks status=sent for real.

import { log } from "../shared/logger.js";

function extensionContextAlive(): boolean {
  try {
    return typeof chrome !== "undefined" && chrome.runtime?.id !== undefined;
  } catch {
    return false;
  }
}

const DETAIL_VIEW_SELECTOR = '[data-pagelet="BizP13NInboxIGPostDetailView"]';
const COMMENT_ROW_SELECTOR = `${DETAIL_VIEW_SELECTOR} .x78zum5.x2lwn1j.xeuugli.x1ybmbna`;
const COMMENT_TEXTAREA_SELECTOR = `${DETAIL_VIEW_SELECTOR} textarea[placeholder*="Add a comment"]`;
// "Replying to @handle" banner appears AFTER clicking Reply. Used as the
// signal that the auto-mention has hydrated and we can safely type.
const REPLYING_TO_BANNER_TEXT_RE = /^Replying to @/i;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function burstDelayMs(): number {
  return 1200 + Math.floor(Math.random() * 1600);
}

function text(el: Element | null | undefined): string {
  return el?.textContent?.trim() ?? "";
}

function readMetaPostIdFromUrl(): string | null {
  try {
    return new URL(location.href).searchParams.get("selected_item_id");
  } catch {
    return null;
  }
}

async function navigateToPost(metaPostId: string, timeoutMs = 8_000): Promise<boolean> {
  if (readMetaPostIdFromUrl() === metaPostId) return true;
  const url = new URL(location.href);
  url.searchParams.set("selected_item_id", metaPostId);
  history.replaceState(null, "", url.toString());
  window.dispatchEvent(new PopStateEvent("popstate"));
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (readMetaPostIdFromUrl() === metaPostId) return true;
    await sleep(150);
  }
  return false;
}

async function waitForDetailView(timeoutMs = 8_000): Promise<HTMLElement | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const detail = document.querySelector<HTMLElement>(DETAIL_VIEW_SELECTOR);
    if (detail !== null) return detail;
    await sleep(150);
  }
  return null;
}

/**
 * Find the comment row whose commenter handle + timestamp match the
 * target. Comments without a matching timestamp on the page yet (e.g.
 * older comments under a "View more comments" button) return null — caller
 * should expand and retry.
 */
function findCommentRow(handle: string, utime: number): HTMLElement | null {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(COMMENT_ROW_SELECTOR));
  for (const row of rows) {
    const handleEl = row.querySelector<HTMLElement>("a[href] span.xt0b8zv");
    const rowHandle = text(handleEl);
    if (rowHandle.toLowerCase() !== handle.toLowerCase()) continue;
    const tsEl = row.querySelector<HTMLElement>("abbr.livetimestamp[data-utime]");
    const tsStr = tsEl?.getAttribute("data-utime") ?? "";
    const rowUtime = tsStr ? parseInt(tsStr, 10) : NaN;
    if (!Number.isFinite(rowUtime)) continue;
    // Allow ±2s slop in case Meta rounds. utime values are seconds.
    if (Math.abs(rowUtime - utime) <= 2) return row;
  }
  return null;
}

// "View more comments (N)" button — expand until either the comment we
// want appears in the DOM, or we hit the cap, or the button is gone.
async function expandUntilFound(handle: string, utime: number, cap = 8): Promise<HTMLElement | null> {
  for (let i = 0; i < cap; i++) {
    const found = findCommentRow(handle, utime);
    if (found) return found;
    const btn = document.querySelector<HTMLElement>(`${DETAIL_VIEW_SELECTOR} button._4jy0`);
    if (!btn || !text(btn).toLowerCase().includes("more comments")) return null;
    btn.click();
    log.info("comment-sender: expanded older comments", { pass: i + 1 });
    await sleep(900);
  }
  return null;
}

function findReplyLink(row: HTMLElement): HTMLElement | null {
  // Each row has a meta line with [time abbr] [a Reply] [Send message btn] …
  // The Reply link is the first <a> whose text is exactly "Reply".
  const anchors = Array.from(row.querySelectorAll<HTMLElement>("a"));
  for (const a of anchors) {
    if (text(a).toLowerCase() === "reply") return a;
  }
  return null;
}

function findTextarea(): HTMLTextAreaElement | null {
  return document.querySelector<HTMLTextAreaElement>(COMMENT_TEXTAREA_SELECTOR);
}

// "Replying to @handle" banner — confirms the reply context loaded and
// the textarea has been auto-populated with "@handle ".
function replyBannerForHandle(handle: string): HTMLElement | null {
  const spans = Array.from(document.querySelectorAll<HTMLElement>(`${DETAIL_VIEW_SELECTOR} span`));
  for (const span of spans) {
    const t = text(span);
    if (REPLYING_TO_BANNER_TEXT_RE.test(t) && t.toLowerCase().includes(`@${handle.toLowerCase()}`)) {
      return span;
    }
  }
  return null;
}

async function waitForReplyContext(handle: string, timeoutMs = 5_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (replyBannerForHandle(handle) !== null) return true;
    await sleep(150);
  }
  return false;
}

/**
 * Submit button lives at the very end of the composer container, below the
 * textarea + saved-replies/like icons. It's a `<div role="button">` with no
 * accessible label — we locate by walking up from the textarea to the
 * composer wrapper, then finding the LAST role=button inside.
 */
function findSubmitButton(textarea: HTMLTextAreaElement): HTMLElement | null {
  let composer: HTMLElement | null = textarea.parentElement;
  for (let i = 0; i < 8 && composer !== null; i++) {
    if (composer.querySelector<HTMLElement>('[role="button"][tabindex="0"]')) {
      // Found the composer wrapper. Submit is the LAST role=button in it.
      const buttons = Array.from(composer.querySelectorAll<HTMLElement>('[role="button"][tabindex="0"]'));
      // Exclude the saved-replies button (has aria-label="Insert saved reply").
      const sendCandidates = buttons.filter((b) => {
        const aria = b.getAttribute("aria-label") ?? "";
        return aria.length === 0;
      });
      return sendCandidates.at(-1) ?? buttons.at(-1) ?? null;
    }
    composer = composer.parentElement;
  }
  return null;
}

// Append OUR text after the auto-filled "@handle " — Lexical-style
// execCommand("insertText") ensures React picks up the change. Plain
// .value assignment is silently ignored by React's controlled-input.
async function appendIntoTextarea(textarea: HTMLTextAreaElement, ourText: string): Promise<void> {
  textarea.focus();
  // Move cursor to end so insertText appends rather than replaces.
  const end = textarea.value.length;
  textarea.setSelectionRange(end, end);
  // Some BS comment composers ARE plain <textarea> not Lexical — try the
  // execCommand path first (works for both), fall back to setting .value +
  // dispatching events if execCommand was a no-op.
  const before = textarea.value;
  document.execCommand("insertText", false, ourText);
  await sleep(60);
  if (textarea.value === before) {
    // Fallback: assign + fire events.
    textarea.value = before + ourText;
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(60);
  }
}

async function clickReplyAndWaitForBanner(row: HTMLElement, handle: string): Promise<boolean> {
  const link = findReplyLink(row);
  if (!link) return false;
  link.click();
  log.info("comment-sender: clicked Reply", { handle });
  return await waitForReplyContext(handle);
}

async function sendOneFragment(
  row: HTMLElement,
  handle: string,
  fragment: string,
): Promise<{ ok: boolean; reason?: string }> {
  const armed = await clickReplyAndWaitForBanner(row, handle);
  if (!armed) return { ok: false, reason: "reply_context_never_armed" };

  const textarea = findTextarea();
  if (!textarea) return { ok: false, reason: "no_textarea" };

  await appendIntoTextarea(textarea, fragment);

  // Sanity check: textarea should now contain our fragment somewhere after
  // the auto-@mention. Bail if not — Lexical/React may have rejected it.
  if (!textarea.value.includes(fragment.slice(0, Math.min(20, fragment.length)))) {
    return { ok: false, reason: "fragment_text_mismatch" };
  }

  const submit = findSubmitButton(textarea);
  if (!submit) return { ok: false, reason: "no_submit_button" };
  submit.click();
  log.info("comment-sender: clicked Submit", { handle, preview: fragment.slice(0, 40) });

  // Wait for the textarea to clear — BS resets it after a successful send.
  const deadline = Date.now() + 4_000;
  while (Date.now() < deadline) {
    await sleep(150);
    const stillThere = findTextarea()?.value ?? "";
    if (stillThere.trim().length === 0) return { ok: true };
  }
  return { ok: false, reason: "submit_timeout" };
}

interface SendCommentRequest {
  meta_post_id: string;
  commenter_handle: string;
  comment_utime: number;
  comment_id: string;
  text: string;
  messages?: string[];
}

async function performCommentSend(
  req: SendCommentRequest,
): Promise<{ ok: boolean; reason?: string; sent_count?: number }> {
  // Step 1: navigate to the right post via URL
  const onPost = await navigateToPost(req.meta_post_id);
  if (!onPost) return { ok: false, reason: "navigation_timeout" };
  const detail = await waitForDetailView();
  if (!detail) return { ok: false, reason: "detail_view_never_mounted" };
  // Give the comments list a beat to render
  await sleep(1_200);

  // Step 2: find the row (expand "View more comments" if it's older)
  const row = await expandUntilFound(req.commenter_handle, req.comment_utime);
  if (!row) {
    return {
      ok: false,
      reason: `comment_row_not_found: @${req.commenter_handle} @ utime=${req.comment_utime}`,
    };
  }

  const sequence = Array.isArray(req.messages) && req.messages.length > 1 ? req.messages : [req.text];
  let sentCount = 0;
  for (let i = 0; i < sequence.length; i++) {
    const fragment = sequence[i]!;
    if (fragment.trim().length === 0) continue;
    const result = await sendOneFragment(row, req.commenter_handle, fragment);
    if (!result.ok) {
      return {
        ok: false,
        reason: `${result.reason ?? "send_failed"} (sent ${sentCount}/${sequence.length})`,
        sent_count: sentCount,
      };
    }
    sentCount++;
    if (i < sequence.length - 1) {
      const wait = burstDelayMs();
      log.info("comment-sender: burst pause", { idx: i + 1, of: sequence.length, wait_ms: wait });
      await sleep(wait);
    }
  }

  return { ok: true, sent_count: sentCount };
}

let installed = false;

export function installCommentSender(): void {
  if (installed) return;
  installed = true;
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.kind !== "send_comment_reply") return false;
    if (!extensionContextAlive()) {
      sendResponse({ ok: false, reason: "context_invalidated" });
      return true;
    }
    const req = msg.payload as SendCommentRequest | undefined;
    if (
      !req ||
      typeof req.meta_post_id !== "string" ||
      typeof req.commenter_handle !== "string" ||
      typeof req.comment_utime !== "number" ||
      typeof req.text !== "string"
    ) {
      sendResponse({ ok: false, reason: "invalid_payload" });
      return true;
    }
    log.info("comment-sender: send_comment_reply received", {
      meta_post_id: req.meta_post_id,
      handle: req.commenter_handle,
      preview: req.text.slice(0, 40),
      burst_count: req.messages?.length ?? 1,
    });
    performCommentSend(req)
      .then((result) => sendResponse(result))
      .catch((err) => {
        log.warn("comment-sender: performCommentSend threw", err);
        sendResponse({ ok: false, reason: String(err instanceof Error ? err.message : err) });
      });
    return true; // async response
  });
  log.info("comment-sender: listener installed");
}
