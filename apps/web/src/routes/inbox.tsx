// apps/web/src/routes/inbox.tsx
// Unified, platform-badged DM inbox. Left rail = platform filter chips + thread
// list across every selected live connector. Right pane is a Phase 8 placeholder
// for the transcript + reply composer.

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { useConnectors } from "../hooks/use-connectors.js";
import { PlatformBadge } from "../components/platform-badge.js";
import { PlatformFilter } from "../components/platform-filter.js";
import type { Platform } from "../lib/api.js";

interface ThreadRow {
  platform: Platform;
  thread_id: string;
  participant: string;
  snippet: string;
  last_activity_at: string | null;
  unread: number;
}

function asThreadRow(value: unknown, platform: Platform): ThreadRow | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const threadId = typeof v.thread_id === "string" ? v.thread_id : null;
  const participant = typeof v.participant === "string" ? v.participant : null;
  if (threadId === null || participant === null) return null;
  const snippet = typeof v.snippet === "string" ? v.snippet : "";
  const lastActivityAt = typeof v.last_activity_at === "string" ? v.last_activity_at : null;
  const unread = typeof v.unread === "number" ? v.unread : 0;
  return { platform, thread_id: threadId, participant, snippet, last_activity_at: lastActivityAt, unread };
}

function formatTimestamp(iso: string | null): string {
  if (iso === null) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export function Inbox(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const { connectors, loaded } = useConnectors(selectedAvatar);

  const liveConnectors = useMemo(() => connectors.filter((c) => c.connected), [connectors]);
  const available = useMemo(() => liveConnectors.map((c) => c.platform), [liveConnectors]);
  const availableKey = useMemo(() => [...available].sort().join(","), [available]);

  const [selected, setSelected] = useState<Set<Platform>>(() => new Set(available));
  const [threads, setThreads] = useState<ThreadRow[] | null>(null);
  const [activeThread, setActiveThread] = useState<ThreadRow | null>(null);

  // Re-sync filter chips when the set of live connectors changes.
  useEffect(() => {
    setSelected(new Set(availableKey === "" ? [] : (availableKey.split(",") as Platform[])));
  }, [availableKey]);

  const selectedKey = useMemo(() => [...selected].sort().join(","), [selected]);

  useEffect(() => {
    if (selectedAvatar === null) return;
    let cancelled = false;
    const platforms: Platform[] = selectedKey === "" ? [] : (selectedKey.split(",") as Platform[]);
    if (platforms.length === 0) {
      setThreads([]);
      return;
    }
    setThreads(null);
    Promise.all(
      platforms.map((p) =>
        fetch(`/api/avatars/${encodeURIComponent(selectedAvatar)}/dm/${p}/threads`)
          .then((r) => (r.ok ? r.json() : []))
          .then((list: unknown): ThreadRow[] => {
            if (!Array.isArray(list)) return [];
            const mapped: ThreadRow[] = [];
            for (const item of list) {
              const row = asThreadRow(item, p);
              if (row !== null) mapped.push(row);
            }
            return mapped;
          })
          .catch((): ThreadRow[] => []),
      ),
    ).then((groups) => {
      if (cancelled) return;
      const merged = groups.flat();
      merged.sort((a, b) => (b.last_activity_at ?? "").localeCompare(a.last_activity_at ?? ""));
      setThreads(merged);
    });
    return (): void => {
      cancelled = true;
    };
  }, [selectedAvatar, selectedKey]);

  // Clear active thread if it no longer matches the selected filter set.
  useEffect(() => {
    if (activeThread === null) return;
    if (!selected.has(activeThread.platform)) setActiveThread(null);
  }, [selected, activeThread]);

  if (selectedAvatar === null) return <div className="p-8">Pick a persona first.</div>;

  if (loaded && liveConnectors.length === 0) {
    return (
      <div className="p-8 max-w-2xl mx-auto">
        <h1 className="text-2xl font-semibold mb-2">Inbox</h1>
        <p className="text-sm text-gray-600">
          No platforms are connected for @{selectedAvatar} yet. Visit{" "}
          <a href="/connections" className="text-blue-600 hover:underline">
            Connections
          </a>{" "}
          to wire up a connector.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(280px,30%)_1fr] h-screen">
      <aside className="border-r border-gray-200 bg-white overflow-y-auto">
        <div className="p-4 border-b border-gray-100">
          <h1 className="text-lg font-semibold mb-3">Inbox</h1>
          <PlatformFilter available={available} selected={selected} onChange={setSelected} />
        </div>
        {threads === null ? (
          <div className="p-6 text-sm text-gray-500">loading…</div>
        ) : threads.length === 0 ? (
          <div className="p-6 text-sm text-gray-500">
            No threads yet. Backend thread index ships in Phase 8.
          </div>
        ) : (
          <ul>
            {threads.map((t) => {
              const isActive =
                activeThread !== null &&
                activeThread.platform === t.platform &&
                activeThread.thread_id === t.thread_id;
              return (
                <li key={`${t.platform}:${t.thread_id}`}>
                  <button
                    type="button"
                    onClick={() => setActiveThread(t)}
                    className={`w-full text-left px-4 py-3 border-b border-gray-100 hover:bg-gray-50 ${
                      isActive ? "bg-blue-50" : ""
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <PlatformBadge platform={t.platform} />
                      <span className="text-sm font-medium truncate">{t.participant}</span>
                      {t.unread > 0 && (
                        <span className="ml-auto text-xs bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full">
                          {t.unread}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="text-xs text-gray-600 truncate flex-1">{t.snippet}</div>
                      <div className="text-[11px] text-gray-400 shrink-0 whitespace-nowrap">
                        {formatTimestamp(t.last_activity_at)}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <section className="bg-gray-50 flex items-center justify-center">
        {activeThread === null ? (
          <div className="text-sm text-gray-500">Pick a thread to read or reply.</div>
        ) : (
          <ThreadDetailPlaceholder thread={activeThread} />
        )}
      </section>
    </div>
  );
}

function ThreadDetailPlaceholder({ thread }: { thread: ThreadRow }): ReactElement {
  return (
    <div className="w-full h-full p-6 overflow-y-auto bg-white">
      <div className="flex items-center gap-2 text-xs text-gray-500 mb-2">
        <PlatformBadge platform={thread.platform} />
        <span>thread {thread.thread_id}</span>
      </div>
      <h2 className="font-semibold mb-2">{thread.participant}</h2>
      <div className="text-sm text-gray-600">Phase 8 wires the real transcript + reply composer here.</div>
    </div>
  );
}
