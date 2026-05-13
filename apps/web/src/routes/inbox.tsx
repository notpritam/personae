// apps/web/src/routes/inbox.tsx
// Scrape-driven inbox surface. Reads InboxList per platform (left rail) and
// ScrapedThreadDoc per thread (right pane). Both are populated by the browser
// extension scrapers; we just poll every 4s so the UI feels live.

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import {
  api,
  type InboxList,
  type ScrapedThreadDoc,
  type ScrapedThreadEntry,
  type ScrapedThreadMessage,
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

interface MessageGroup {
  ts_label: string | null;
  items: ScrapedThreadMessage[];
}

interface RefreshButtonProps {
  label: string;
  onClick: () => Promise<void>;
}

function RefreshButton({ label, onClick }: RefreshButtonProps): ReactElement {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const handle = async (): Promise<void> => {
    if (busy) return;
    setErr(null);
    setBusy(true);
    try {
      await onClick();
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      // 3s lockout so we don't spam the extension.
      setTimeout(() => setBusy(false), 3_000);
    }
  };
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => {
          void handle();
        }}
        disabled={busy}
        className="text-xs px-2 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
      >
        {busy && (
          <span
            aria-hidden
            className="inline-block w-3 h-3 rounded-full border-2 border-gray-300 border-t-gray-600 animate-spin"
          />
        )}
        <span>{label}</span>
      </button>
      {err !== null && <span className="text-[11px] text-red-500">{err}</span>}
    </div>
  );
}

function groupByTsLabel(messages: ScrapedThreadMessage[]): MessageGroup[] {
  const groups: MessageGroup[] = [];
  let current: MessageGroup | null = null;
  for (const m of messages) {
    const label = m.ts_label ?? null;
    if (current === null || current.ts_label !== label) {
      current = { ts_label: label, items: [] };
      groups.push(current);
    }
    current.items.push(m);
  }
  return groups;
}

export function Inbox(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const [inboxList, setInboxList] = useState<InboxList | null>(null);
  const [inboxLoaded, setInboxLoaded] = useState(false);
  const [active, setActive] = useState<ScrapedThreadEntry | null>(null);
  const [threadDoc, setThreadDoc] = useState<ScrapedThreadDoc | null>(null);
  const [threadLoaded, setThreadLoaded] = useState(false);

  useEffect(() => {
    if (selectedAvatar === null) {
      setInboxList(null);
      setInboxLoaded(false);
      setActive(null);
      return;
    }
    let cancelled = false;
    const fetchOnce = (): void => {
      api
        .listInboxLists(selectedAvatar)
        .then((lists) => {
          if (cancelled) return;
          setInboxList(lists[0] ?? null);
          setInboxLoaded(true);
        })
        .catch(() => {
          if (cancelled) return;
          setInboxLoaded(true);
        });
    };
    setInboxLoaded(false);
    fetchOnce();
    const id = setInterval(fetchOnce, 4_000);
    return (): void => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selectedAvatar]);

  const threads = useMemo<ScrapedThreadEntry[]>(() => {
    if (inboxList === null) return [];
    return [...inboxList.threads].sort((a, b) =>
      (b.last_activity_ts ?? "").localeCompare(a.last_activity_ts ?? ""),
    );
  }, [inboxList]);

  useEffect(() => {
    if (selectedAvatar === null || active === null || inboxList === null) {
      setThreadDoc(null);
      setThreadLoaded(false);
      return;
    }
    let cancelled = false;
    const platform = inboxList.platform;
    const thread_key = active.thread_key;
    const fetchOnce = (): void => {
      api
        .getThreadMessages(selectedAvatar, platform, thread_key)
        .then((doc) => {
          if (cancelled) return;
          setThreadDoc(doc);
          setThreadLoaded(true);
        })
        .catch(() => {
          if (cancelled) return;
          setThreadLoaded(true);
        });
    };
    setThreadDoc(null);
    setThreadLoaded(false);
    fetchOnce();
    const id = setInterval(fetchOnce, 4_000);
    return (): void => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selectedAvatar, active, inboxList]);

  if (selectedAvatar === null) {
    return <div className="p-8">Pick a persona first.</div>;
  }

  const participantName = threadDoc?.meta.participant_name ?? active?.sender_name ?? "";
  const participantAvatarUrl = threadDoc?.meta.participant_avatar_url ?? active?.avatar_url ?? undefined;

  return (
    <div className="grid grid-cols-[minmax(280px,30%)_1fr] h-screen">
      <aside className="border-r border-gray-200 bg-white overflow-y-auto">
        <div className="p-4 border-b border-gray-100">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-lg font-semibold">Inbox</h1>
            {inboxList !== null && (
              <RefreshButton
                label="Refresh all"
                onClick={() => api.refreshInbox(selectedAvatar, inboxList.platform)}
              />
            )}
          </div>
          {inboxList !== null && (
            <div className="text-[11px] text-gray-400 mt-1">
              {inboxList.platform} · updated {formatLastActivity(inboxList.updated_at)}
            </div>
          )}
        </div>
        {!inboxLoaded ? (
          <div className="p-6 text-sm text-gray-500">loading…</div>
        ) : threads.length === 0 ? (
          <div className="p-6 text-sm text-gray-500">No threads scraped yet</div>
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
                        <span
                          className={`text-sm truncate ${
                            t.unread === true ? "font-semibold" : "font-medium"
                          }`}
                        >
                          {t.sender_name}
                        </span>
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
                {...(participantAvatarUrl !== undefined ? { url: participantAvatarUrl } : {})}
                name={participantName}
              />
              <div>
                <div className="font-semibold">{participantName}</div>
                <div className="text-xs text-gray-500">{inboxList?.platform ?? ""}</div>
              </div>
              {inboxList !== null && active !== null && (
                <div className="ml-auto flex items-center gap-2">
                  <RefreshButton
                    label="Refresh"
                    onClick={() => api.refreshThread(selectedAvatar, inboxList.platform, active.thread_key)}
                  />
                  <RefreshButton
                    label="Deep validate"
                    onClick={() =>
                      api.deepRescrapeThread(selectedAvatar, inboxList.platform, active.thread_key)
                    }
                  />
                </div>
              )}
            </header>
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2">
              {!threadLoaded ? (
                <div className="text-sm text-gray-500">loading…</div>
              ) : threadDoc === null || threadDoc.messages.length === 0 ? (
                <div className="text-sm text-gray-500">No messages logged for this thread yet.</div>
              ) : (
                groupByTsLabel(threadDoc.messages).map((group, gi) => (
                  <div key={`group-${gi}`} className="space-y-2">
                    {group.ts_label !== null && group.ts_label !== "" && (
                      <div className="flex justify-center my-3">
                        <span className="text-[11px] text-gray-400 uppercase tracking-wide">
                          {group.ts_label}
                        </span>
                      </div>
                    )}
                    {group.items.map((m) => {
                      const hasText = m.text.length > 0;
                      const hasImage = m.image_url !== undefined && m.image_url.length > 0;
                      return (
                        <div
                          key={m.message_id}
                          className={`flex ${m.dir === "out" ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`max-w-[70%] rounded-2xl overflow-hidden ${
                              m.dir === "out"
                                ? "bg-blue-500 text-white rounded-br-sm"
                                : "bg-gray-200 text-gray-900 rounded-bl-sm"
                            } ${hasImage && !hasText ? "p-0" : "px-3 py-2"}`}
                          >
                            {hasImage && (
                              <a href={m.image_url} target="_blank" rel="noreferrer" className="block">
                                <img src={m.image_url} alt="" className="max-w-full max-h-72 block" />
                              </a>
                            )}
                            {hasText && (
                              <div className={`text-sm whitespace-pre-wrap ${hasImage ? "px-3 py-2" : ""}`}>
                                {m.text}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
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
