// apps/web/src/routes/inbox.tsx
// Fan-driven inbox surface. Left rail reads /fans (per-person aggregate that
// survives scrape cache wipes); the right pane still reads ScrapedThreadDoc
// per (platform, handle) — keyed off the fan's identities[0] until manual
// cross-platform merge is in scope.

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { Markdown } from "../components/markdown.js";
import { api, type FanListEntry, type ScrapedThreadDoc, type ScrapedThreadMessage } from "../lib/api.js";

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

type RightTab = "chat" | "facts" | "likes" | "dislikes" | "boundaries" | "timeline" | "notes" | "context";

type ReadOnlyTab = "facts" | "likes" | "dislikes" | "boundaries" | "timeline" | "context";

const READONLY_TABS: ReadonlyArray<ReadOnlyTab> = ["facts", "likes", "dislikes", "boundaries", "timeline"];

const TAB_LABELS: Record<RightTab, string> = {
  chat: "Chat",
  facts: "Facts",
  likes: "Likes",
  dislikes: "Dislikes",
  boundaries: "Boundaries",
  timeline: "Timeline",
  notes: "Notes",
  context: "Context",
};

type ReadOnlyFetcher = (avatar: string, personId: string) => Promise<{ body: string }>;

const READONLY_FETCHERS: Record<ReadOnlyTab, ReadOnlyFetcher> = {
  facts: api.getFanFacts,
  likes: api.getFanLikes,
  dislikes: api.getFanDislikes,
  boundaries: api.getFanBoundaries,
  timeline: api.getFanTimeline,
  context: api.getFanContext,
};

interface ReadOnlyPaneProps {
  avatar: string;
  personId: string;
  tab: ReadOnlyTab;
}

function ReadOnlyPane({ avatar, personId, tab }: ReadOnlyPaneProps): ReactElement {
  const [body, setBody] = useState<string>("");
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [bumpKey, setBumpKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setBody("");
    setErr(null);
    READONLY_FETCHERS[tab](avatar, personId)
      .then((r) => {
        if (cancelled) return;
        setBody(r.body);
        setLoaded(true);
      })
      .catch((e) => {
        if (cancelled) return;
        setErr(String(e instanceof Error ? e.message : e));
        setLoaded(true);
      });
    return (): void => {
      cancelled = true;
    };
  }, [avatar, personId, tab, bumpKey]);

  const handleExtract = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setToast(null);
    setErr(null);
    try {
      const r = await api.extractFacts(avatar, personId);
      setToast(`appended ${r.appended} fact${r.appended === 1 ? "" : "s"}`);
      setBumpKey((k) => k + 1);
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateContext = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setToast(null);
    setErr(null);
    try {
      const r = await api.refreshContext(avatar, personId);
      setToast(`regenerated (${r.length} chars)`);
      setBumpKey((k) => k + 1);
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-full p-6 gap-3 overflow-y-auto">
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-semibold text-gray-700">{TAB_LABELS[tab]}</h2>
        {tab === "facts" && (
          <>
            <button
              type="button"
              onClick={() => {
                void handleExtract();
              }}
              disabled={busy}
              className="text-xs px-3 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-50"
            >
              {busy ? "Re-extracting…" : "Re-extract facts"}
            </button>
            {toast !== null && <span className="text-[11px] text-gray-500">{toast}</span>}
          </>
        )}
        {tab === "context" && (
          <>
            <button
              type="button"
              onClick={() => {
                void handleRegenerateContext();
              }}
              disabled={busy}
              className="text-xs px-3 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-50"
            >
              {busy ? "Regenerating…" : "Regenerate"}
            </button>
            {toast !== null && <span className="text-[11px] text-gray-500">{toast}</span>}
          </>
        )}
      </div>
      {!loaded ? (
        <div className="text-sm text-gray-500">loading…</div>
      ) : err !== null ? (
        <div className="text-sm text-red-500">{err}</div>
      ) : body.trim().length === 0 ? (
        <div className="text-sm text-gray-500 italic">No AI findings yet.</div>
      ) : (
        <div className="bg-white p-4 border border-gray-200 rounded">
          <Markdown body={body} />
        </div>
      )}
    </div>
  );
}

interface NotesPaneProps {
  avatar: string;
  personId: string;
}

function NotesPane({ avatar, personId }: NotesPaneProps): ReactElement {
  const [body, setBody] = useState<string>("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setBody("");
    setErr(null);
    api
      .getFanNotes(avatar, personId)
      .then((r) => {
        if (cancelled) return;
        setBody(r.body);
        setLoaded(true);
      })
      .catch((e) => {
        if (cancelled) return;
        setErr(String(e instanceof Error ? e.message : e));
        setLoaded(true);
      });
    return (): void => {
      cancelled = true;
    };
  }, [avatar, personId]);

  const handleSave = async (): Promise<void> => {
    if (saving) return;
    setSaving(true);
    setErr(null);
    try {
      await api.putFanNotes(avatar, personId, body);
      setSavedAt(Date.now());
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full p-6 gap-3">
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-semibold text-gray-700">Notes</h2>
        <button
          type="button"
          onClick={() => {
            void handleSave();
          }}
          disabled={saving || !loaded}
          className="text-xs px-3 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        {savedAt !== null && !saving && <span className="text-[11px] text-gray-400">saved</span>}
        {err !== null && <span className="text-[11px] text-red-500">{err}</span>}
      </div>
      {!loaded ? (
        <div className="text-sm text-gray-500">loading…</div>
      ) : (
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="flex-1 w-full p-3 border border-gray-200 rounded font-mono text-sm resize-none focus:outline-none focus:ring-1 focus:ring-blue-400"
          placeholder="Operator scratchpad — markdown supported."
        />
      )}
    </div>
  );
}

export function Inbox(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const [fans, setFans] = useState<FanListEntry[]>([]);
  const [fansLoaded, setFansLoaded] = useState(false);
  const [active, setActive] = useState<FanListEntry | null>(null);
  const [threadDoc, setThreadDoc] = useState<ScrapedThreadDoc | null>(null);
  const [threadLoaded, setThreadLoaded] = useState(false);
  const [rightTab, setRightTab] = useState<RightTab>("chat");
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (selectedAvatar === null) {
      setFans([]);
      setFansLoaded(false);
      setActive(null);
      return;
    }
    let cancelled = false;
    const fetchOnce = (): void => {
      api
        .listFans(selectedAvatar)
        .then((list) => {
          if (cancelled) return;
          setFans(list);
          setFansLoaded(true);
        })
        .catch(() => {
          if (cancelled) return;
          setFansLoaded(true);
        });
    };
    setFansLoaded(false);
    fetchOnce();
    const id = setInterval(fetchOnce, 4_000);
    return (): void => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selectedAvatar]);

  // Server already sorts by last_seen_ts desc. Apply the operator's filter on
  // top — matches display_name OR any linked identity handle, case-insensitive.
  const sortedFans = useMemo<FanListEntry[]>(() => {
    const q = filter.trim().toLowerCase();
    if (q.length === 0) return fans;
    return fans.filter((f) => {
      if ((f.profile.display_name ?? "").toLowerCase().includes(q)) return true;
      return f.identities.some((id) => id.handle.toLowerCase().includes(q));
    });
  }, [fans, filter]);

  // Right pane keys off identities[0] — pre-merge, every fan has exactly one
  // (platform, handle). Manual cross-platform merge is out of scope here.
  const activeIdentity = active?.identities[0] ?? null;
  const activePlatform = activeIdentity?.platform ?? null;
  const activeHandle = activeIdentity?.handle ?? null;

  useEffect(() => {
    if (selectedAvatar === null || activePlatform === null || activeHandle === null) {
      setThreadDoc(null);
      setThreadLoaded(false);
      return;
    }
    let cancelled = false;
    const fetchOnce = (): void => {
      api
        .getThreadMessages(selectedAvatar, activePlatform, activeHandle)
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
  }, [selectedAvatar, activePlatform, activeHandle]);

  if (selectedAvatar === null) {
    return <div className="p-8">Pick a persona first.</div>;
  }

  const participantName = threadDoc?.meta.participant_name ?? active?.profile.display_name ?? "";
  const participantAvatarUrl =
    threadDoc?.meta.participant_avatar_url ?? active?.profile.avatar_url ?? undefined;

  return (
    <div className="grid grid-cols-[minmax(280px,30%)_1fr] h-screen">
      <aside className="border-r border-gray-200 bg-white overflow-y-auto">
        <div className="p-4 border-b border-gray-100">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-lg font-semibold">Fans</h1>
            {activePlatform !== null && (
              <RefreshButton
                label="Refresh all"
                onClick={() => api.refreshInbox(selectedAvatar, activePlatform)}
              />
            )}
          </div>
          <div className="text-[11px] text-gray-400 mt-1">
            {sortedFans.length}
            {filter.trim().length > 0 ? ` of ${fans.length} match` : " known"}
          </div>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Search by name or handle…"
            className="mt-2 w-full border border-gray-200 rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
        {!fansLoaded ? (
          <div className="p-6 text-sm text-gray-500">loading…</div>
        ) : sortedFans.length === 0 ? (
          <div className="p-6 text-sm text-gray-500">No fans tracked yet</div>
        ) : (
          <ul>
            {sortedFans.map((f) => {
              const isActive = active !== null && active.person_id === f.person_id;
              const name = f.profile.display_name || f.identities[0]?.handle || f.person_id;
              return (
                <li key={f.person_id}>
                  <button
                    type="button"
                    onClick={() => setActive(f)}
                    className={`w-full text-left px-4 py-3 border-b border-gray-100 hover:bg-gray-50 flex items-start gap-3 ${
                      isActive ? "bg-blue-50" : ""
                    }`}
                  >
                    <AvatarBubble
                      {...(f.profile.avatar_url !== undefined ? { url: f.profile.avatar_url } : {})}
                      name={name}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-sm truncate font-medium">{name}</span>
                        {f.profile.msg_count > 0 && (
                          <span className="text-[10px] text-gray-500 bg-gray-100 rounded-full px-1.5 py-0.5 shrink-0">
                            {f.profile.msg_count}
                          </span>
                        )}
                        <span className="ml-auto text-[11px] text-gray-400 shrink-0 whitespace-nowrap">
                          {formatLastActivity(f.profile.last_seen_ts)}
                        </span>
                      </div>
                      <div className="text-xs text-gray-600 line-clamp-1">{f.profile.last_preview ?? ""}</div>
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
            Pick a fan to read.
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
                <div className="text-xs text-gray-500">{activePlatform ?? ""}</div>
              </div>
              {activePlatform !== null && activeHandle !== null && rightTab === "chat" && (
                <div className="ml-auto flex items-center gap-2">
                  <RefreshButton
                    label="Refresh"
                    onClick={() => api.refreshThread(selectedAvatar, activePlatform, activeHandle)}
                  />
                  <RefreshButton
                    label="Deep validate"
                    onClick={() => api.deepRescrapeThread(selectedAvatar, activePlatform, activeHandle)}
                  />
                </div>
              )}
            </header>
            <nav className="border-b border-gray-200 bg-white px-6 flex gap-4 text-xs overflow-x-auto">
              {(["chat", ...READONLY_TABS, "notes", "context"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setRightTab(t)}
                  className={`py-2 border-b-2 -mb-px whitespace-nowrap ${
                    rightTab === t
                      ? "border-blue-500 text-gray-900 font-medium"
                      : "border-transparent text-gray-500 hover:text-gray-700"
                  }`}
                >
                  {TAB_LABELS[t]}
                </button>
              ))}
            </nav>
            {rightTab === "notes" ? (
              <NotesPane avatar={selectedAvatar} personId={active.person_id} />
            ) : rightTab !== "chat" ? (
              <ReadOnlyPane avatar={selectedAvatar} personId={active.person_id} tab={rightTab} />
            ) : (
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
            )}
          </>
        )}
      </section>
    </div>
  );
}
