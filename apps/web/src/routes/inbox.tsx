// apps/web/src/routes/inbox.tsx
// Scrape-driven inbox. The browser extension dumps a snapshot of the
// Business Suite thread list to ~/.personae/avatars/<n>/scrape/inbox_<platform>.json;
// this route reads that file plus the per-thread chat.jsonl tail.

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import {
  api,
  type InboxSnapshot,
  type Platform,
  type ScrapedThreadEntry,
  type ThreadMessage,
} from "../lib/api.js";

function formatLastActivity(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function initialFor(name: string): string {
  const c = name.trim().charAt(0);
  return c.length > 0 ? c.toUpperCase() : "?";
}

interface AvatarBubbleProps {
  url?: string;
  name: string;
}

function AvatarBubble({ url, name }: AvatarBubbleProps): ReactElement {
  if (url !== undefined && url !== "") {
    return <img src={url} alt="" className="w-10 h-10 rounded-full object-cover shrink-0 bg-gray-100" />;
  }
  return (
    <div className="w-10 h-10 rounded-full shrink-0 bg-gradient-to-br from-indigo-400 to-purple-500 text-white text-sm font-semibold flex items-center justify-center">
      {initialFor(name)}
    </div>
  );
}

export function Inbox(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const [snapshot, setSnapshot] = useState<InboxSnapshot | null>(null);
  const [snapshotsLoaded, setSnapshotsLoaded] = useState(false);
  const [active, setActive] = useState<ScrapedThreadEntry | null>(null);
  const [messages, setMessages] = useState<ThreadMessage[] | null>(null);

  useEffect(() => {
    if (selectedAvatar === null) {
      setSnapshot(null);
      setSnapshotsLoaded(false);
      setActive(null);
      return;
    }
    let cancelled = false;
    const fetchOnce = (): void => {
      api
        .listInboxSnapshots(selectedAvatar)
        .then((snaps) => {
          if (cancelled) return;
          setSnapshot(snaps[0] ?? null);
          setSnapshotsLoaded(true);
        })
        .catch(() => {
          if (cancelled) return;
          setSnapshotsLoaded(true);
        });
    };
    setSnapshotsLoaded(false);
    fetchOnce();
    // Live poll — extension pushes snapshots every ~10s; we pull every 4s so
    // the inbox feels reactive without flooding the server.
    const id = setInterval(fetchOnce, 4_000);
    return (): void => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selectedAvatar]);

  const threads = useMemo<ScrapedThreadEntry[]>(() => {
    if (snapshot === null) return [];
    return [...snapshot.threads].sort((a, b) =>
      (b.last_activity_ts ?? "").localeCompare(a.last_activity_ts ?? ""),
    );
  }, [snapshot]);

  // Load chat tail when active thread changes; keep refreshing every 4s.
  useEffect(() => {
    if (selectedAvatar === null || active === null || snapshot === null) {
      setMessages(null);
      return;
    }
    let cancelled = false;
    const platform = snapshot.platform as Platform;
    const handle = active.sender_name;
    const fetchTail = (): void => {
      api
        .listThreadMessages(selectedAvatar, platform, handle)
        .then((tail) => {
          if (cancelled) return;
          setMessages(tail);
        })
        .catch(() => {
          if (cancelled) return;
          setMessages([]);
        });
    };
    setMessages(null);
    fetchTail();
    const id = setInterval(fetchTail, 4_000);
    return (): void => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selectedAvatar, active, snapshot]);

  if (selectedAvatar === null) {
    return <div className="p-8">Pick a persona first.</div>;
  }

  return (
    <div className="grid grid-cols-[minmax(280px,30%)_1fr] h-screen">
      <aside className="border-r border-gray-200 bg-white overflow-y-auto">
        <div className="p-4 border-b border-gray-100">
          <h1 className="text-lg font-semibold">Inbox</h1>
          {snapshot !== null && (
            <div className="text-[11px] text-gray-400 mt-1">
              {snapshot.platform} · updated {formatLastActivity(snapshot.updated_at)}
            </div>
          )}
        </div>
        {!snapshotsLoaded ? (
          <div className="p-6 text-sm text-gray-500">loading…</div>
        ) : threads.length === 0 ? (
          <div className="p-6 text-sm text-gray-500">
            No threads scraped yet — extension hasn&apos;t sent a snapshot.
          </div>
        ) : (
          <ul>
            {threads.map((t) => {
              const isActive = active !== null && active.thread_key === t.thread_key;
              return (
                <li key={t.thread_key}>
                  <button
                    type="button"
                    onClick={() => setActive(t)}
                    className={`w-full text-left px-4 py-3 border-b border-gray-100 hover:bg-gray-50 flex items-start gap-3 ${
                      isActive ? "bg-blue-50" : ""
                    }`}
                  >
                    <AvatarBubble
                      {...(t.avatar_url !== undefined ? { url: t.avatar_url } : {})}
                      name={t.sender_name}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-sm font-medium truncate">{t.sender_name}</span>
                        {t.unread === true && <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />}
                        <span className="ml-auto text-[11px] text-gray-400 shrink-0 whitespace-nowrap">
                          {formatLastActivity(t.last_activity_ts)}
                        </span>
                      </div>
                      <div className="text-xs text-gray-600 line-clamp-1">{t.snippet}</div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <section className="bg-gray-50 flex flex-col h-screen overflow-hidden">
        {active === null ? (
          <div className="flex-1 flex items-center justify-center text-sm text-gray-500">
            Pick a thread to read.
          </div>
        ) : (
          <>
            <header className="border-b border-gray-200 bg-white px-6 py-4 flex items-center gap-3">
              <AvatarBubble
                {...(active.avatar_url !== undefined ? { url: active.avatar_url } : {})}
                name={active.sender_name}
              />
              <div>
                <div className="font-semibold">{active.sender_name}</div>
                <div className="text-xs text-gray-500">{snapshot?.platform ?? ""}</div>
              </div>
            </header>
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2">
              {messages === null ? (
                <div className="text-sm text-gray-500">loading…</div>
              ) : messages.length === 0 ? (
                <div className="text-sm text-gray-500">No messages logged for this thread yet.</div>
              ) : (
                messages.map((m, i) => (
                  <div
                    key={m.message_id ?? `${m.ts}:${i}`}
                    className={`flex ${m.dir === "out" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[70%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${
                        m.dir === "out"
                          ? "bg-blue-500 text-white rounded-br-sm"
                          : "bg-gray-200 text-gray-900 rounded-bl-sm"
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
