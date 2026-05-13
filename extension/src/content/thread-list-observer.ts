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

export interface ThreadSnapshotEntry {
  thread_key: string;
  sender_name: string;
  snippet: string;
  last_activity_ts?: string;
  avatar_url?: string;
  unread?: boolean;
}

export interface ThreadListObserverOpts {
  onActivity: (activity: ThreadActivity) => void;
  onSnapshot?: (threads: ThreadSnapshotEntry[]) => void;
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
    const snapshot: ThreadSnapshotEntry[] = [];
    const seenSnapshotKeys = new Set<string>();
    for (const row of rows) {
      // Extract title + snippet defensively.
      const textBlocks = Array.from(row.querySelectorAll<HTMLElement>("div._4ik4"));
      const senderName = textBlocks[0]?.textContent?.trim() ?? "";
      const snippet = textBlocks[1]?.textContent?.trim() ?? "";
      if (!senderName) continue;

      // Try to extract the deep-link anchor + selected_item_id; tolerate absence.
      const anchor = row.querySelector<HTMLAnchorElement>(
        'a[href*="/latest/inbox/"][href*="selected_item_id="]',
      );
      let threadId = "";
      if (anchor) {
        try {
          const url = new URL(anchor.href, location.href);
          threadId = url.searchParams.get("selected_item_id") ?? "";
        } catch {
          threadId = "";
        }
      }

      // Snapshot entry — every parseable row, regardless of dedup state.
      // thread_key falls back to sender_name when no selected_item_id is available.
      const threadKey = threadId !== "" ? threadId : senderName;
      if (!seenSnapshotKeys.has(threadKey)) {
        seenSnapshotKeys.add(threadKey);
        // Try to extract round profile pic at <img class="img"> width 48.
        let avatarUrl: string | undefined;
        const img = row.querySelector<HTMLImageElement>("img.img");
        if (img && img.src) avatarUrl = img.src;

        // Try to extract last activity ts from <abbr data-utime="<unix>">.
        let lastActivityTs: string | undefined;
        const abbr = row.querySelector<HTMLElement>("abbr[data-utime]");
        if (abbr) {
          const utime = abbr.getAttribute("data-utime");
          if (utime !== null) {
            const n = Number(utime);
            if (Number.isFinite(n) && n > 0) {
              lastActivityTs = new Date(n * 1000).toISOString();
            }
          }
        }

        // Unread heuristic — presence of an x14d9hfi-marked node anywhere in
        // the row indicates unread styling. Defensive: omit when uncertain.
        let unread: boolean | undefined;
        const unreadNode = row.querySelector(".x14d9hfi");
        if (unreadNode !== null) unread = true;

        const entry: ThreadSnapshotEntry = {
          thread_key: threadKey,
          sender_name: senderName,
          snippet,
        };
        if (lastActivityTs !== undefined) entry.last_activity_ts = lastActivityTs;
        if (avatarUrl !== undefined) entry.avatar_url = avatarUrl;
        if (unread !== undefined) entry.unread = unread;
        snapshot.push(entry);
      }

      // Activity emission path — unchanged: requires a deep-link threadId,
      // dedupes on snippet, and skips the initial seeding pass.
      if (!anchor || threadId === "") continue;
      const lastSnippet = lastSnippetByThreadId.get(threadId);
      if (lastSnippet === snippet) continue;
      lastSnippetByThreadId.set(threadId, snippet);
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

    if (opts.onSnapshot && snapshot.length > 0) {
      opts.onSnapshot(snapshot);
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

  // Safety-net polling — Business Suite's virtualized list sometimes mutates
  // in ways MutationObserver misses (rendered into off-screen DOM, swapped via
  // React keys, etc.). Re-scan every 10s regardless so the dashboard never
  // sees a stale snapshot for longer than that.
  const poll = setInterval(scan, 10_000);

  return (): void => {
    mo.disconnect();
    clearInterval(poll);
    if (rafToken !== null) cancelAnimationFrame(rafToken);
  };
}
