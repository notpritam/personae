// extension/src/content/thread-list-observer.ts
// Reactive observer over the left thread-rail. Emits "new_activity" when a
// thread row appears or its snippet changes — distinct from the in-conversation
// dom-observer that watches a single open thread's bubbles.

import { log } from "../shared/logger.js";

export interface ThreadActivity {
  thread_url: string;
  thread_id: string;
  sender_name: string;
  snippet: string;
}

export interface ThreadListObserverOpts {
  onActivity: (activity: ThreadActivity) => void;
}

export function startThreadListObserver(opts: ThreadListObserverOpts): () => void {
  log.info("thread-list: observer started");
  const lastSnippetByThreadId = new Map<string, string>();
  let rafToken: number | null = null;
  let seeded = false;

  const scan = (): void => {
    const rows = document.querySelectorAll<HTMLElement>(
      '[data-surface*="bizweb_inbox:thread_list/thread_row"]',
    );
    if (!seeded) {
      log.info("thread-list: seeded", { rowCount: rows.length });
      seeded = true;
    }
    for (const row of rows) {
      // Skip nested surface-wrapper spans that share the same row context.
      // We want the topmost row matching the surface — the outermost wrapper.
      // Heuristic: only act on rows whose nearest <a href="/latest/inbox/..."> hasn't been seen with the same snippet.
      const anchor = row.querySelector<HTMLAnchorElement>(
        'a[href*="/latest/inbox/"][href*="selected_item_id="]',
      );
      if (!anchor) continue;
      let url: URL;
      try {
        url = new URL(anchor.href, location.href);
      } catch {
        continue;
      }
      const threadId = url.searchParams.get("selected_item_id") ?? "";
      if (!threadId) continue;

      // Extract title + snippet defensively.
      const textBlocks = Array.from(row.querySelectorAll<HTMLElement>("div._4ik4"));
      const senderName = textBlocks[0]?.textContent?.trim() ?? "";
      const snippet = textBlocks[1]?.textContent?.trim() ?? "";
      if (!senderName) continue;

      const lastSnippet = lastSnippetByThreadId.get(threadId);
      if (lastSnippet === snippet) continue;
      lastSnippetByThreadId.set(threadId, snippet);

      // Skip the initial seeding pass — only emit when we already had a value
      // OR when the snippet is non-empty (snippet="" can mean the row is still loading).
      // For first-time seen rows, skip the initial emit (we don't want to retroactively
      // open worker tabs for the whole backlog the moment the monitor tab loads).
      if (lastSnippet === undefined) {
        // Seed only — don't emit.
        continue;
      }

      log.info("thread-list: new activity", { threadId, sender_name: senderName, snippet });
      opts.onActivity({
        thread_url: anchor.href,
        thread_id: threadId,
        sender_name: senderName,
        snippet,
      });
    }
  };

  // Initial seed pass — populate lastSnippetByThreadId without emitting.
  scan();

  // Observe the thread list pagelet for mutations.
  const target =
    document.querySelector<HTMLElement>('[data-pagelet="GenericBizInboxThreadListViewBody"]') ??
    document.body;
  const mo = new MutationObserver(() => {
    // Debounce via requestAnimationFrame — Business Suite fires many tiny mutations.
    if (rafToken !== null) return;
    rafToken = requestAnimationFrame(() => {
      rafToken = null;
      scan();
    });
  });
  mo.observe(target, { childList: true, subtree: true, characterData: true });

  return (): void => {
    mo.disconnect();
    if (rafToken !== null) cancelAnimationFrame(rafToken);
  };
}
