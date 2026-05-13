// apps/web/src/routes/inbox.tsx
// Fan-driven inbox surface. Left rail reads /fans (per-person aggregate that
// survives scrape cache wipes); the right pane still reads ScrapedThreadDoc
// per (platform, handle) — keyed off the fan's identities[0] until manual
// cross-platform merge is in scope.

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { Markdown } from "../components/markdown.js";
import { CandidateCard } from "../components/candidate-card.js";
import {
  api,
  type ApprovalRow,
  type FanControls,
  type FanListEntry,
  type ScrapedThreadDoc,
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

// Cheap structural equality so the 4s poll doesn't blow away the chat pane
// on every tick when the data hasn't actually changed. Keys on the fields
// that drive UI: profile.last_seen_ts, msg_count, last_preview, display_name.
function sameFansSignature(a: FanListEntry[], b: FanListEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x.person_id !== y.person_id) return false;
    if (x.profile.last_seen_ts !== y.profile.last_seen_ts) return false;
    if (x.profile.msg_count !== y.profile.msg_count) return false;
    if (x.profile.last_preview !== y.profile.last_preview) return false;
    if (x.profile.display_name !== y.profile.display_name) return false;
  }
  return true;
}

function sameApprovalSignature(a: ApprovalRow[], b: ApprovalRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x.id !== y.id) return false;
    if (x.status !== y.status) return false;
    if (x.candidates.length !== y.candidates.length) return false;
  }
  return true;
}

function sameThreadSignature(a: ScrapedThreadDoc | null, b: ScrapedThreadDoc | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  if (a.messages.length !== b.messages.length) return false;
  if (a.meta.last_updated !== b.meta.last_updated) return false;
  for (let i = 0; i < a.messages.length; i++) {
    if (a.messages[i]!.message_id !== b.messages[i]!.message_id) return false;
    if (a.messages[i]!.text !== b.messages[i]!.text) return false;
  }
  return true;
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

type RightTab =
  | "chat"
  | "facts"
  | "likes"
  | "dislikes"
  | "boundaries"
  | "timeline"
  | "notes"
  | "learned"
  | "context"
  | "controls";

type ReadOnlyTab = "facts" | "likes" | "dislikes" | "boundaries" | "timeline" | "learned" | "context";

const READONLY_TABS: ReadonlyArray<ReadOnlyTab> = [
  "facts",
  "likes",
  "dislikes",
  "boundaries",
  "timeline",
  "learned",
];

const TAB_LABELS: Record<RightTab, string> = {
  chat: "Chat",
  facts: "Facts",
  likes: "Likes",
  dislikes: "Dislikes",
  boundaries: "Boundaries",
  timeline: "Timeline",
  notes: "Notes",
  learned: "Learned",
  context: "Context",
  controls: "Tone & controls",
};

type ReadOnlyFetcher = (avatar: string, personId: string) => Promise<{ body: string }>;

const READONLY_FETCHERS: Record<ReadOnlyTab, ReadOnlyFetcher> = {
  facts: api.getFanFacts,
  likes: api.getFanLikes,
  dislikes: api.getFanDislikes,
  boundaries: api.getFanBoundaries,
  timeline: api.getFanTimeline,
  learned: api.getFanLearned,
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

interface ControlsPaneProps {
  avatar: string;
  personId: string;
}

const TONE_OPTIONS: { value: string; label: string }[] = [
  { value: "default", label: "Default (no opinion)" },
  { value: "casual", label: "Casual" },
  { value: "warm", label: "Warm" },
  { value: "flirty", label: "Flirty" },
  { value: "playful", label: "Playful" },
  { value: "professional", label: "Professional" },
  { value: "cold", label: "Cold / distant" },
  { value: "sarcastic", label: "Sarcastic" },
  { value: "custom", label: "Custom (write below)" },
];

function ControlsPane({ avatar, personId }: ControlsPaneProps): ReactElement {
  const [controls, setControls] = useState<FanControls | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [blocklistDraft, setBlocklistDraft] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    api
      .getFanControls(avatar, personId)
      .then((c) => {
        if (cancelled) return;
        setControls(c);
        setBlocklistDraft(c.topic_blocklist.join(", "));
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

  const patch = (p: Partial<FanControls>): void => {
    setControls((prev) => (prev !== null ? { ...prev, ...p } : prev));
  };

  const save = async (): Promise<void> => {
    if (controls === null || saving) return;
    setSaving(true);
    setErr(null);
    try {
      const next = await api.putFanControls(avatar, personId, {
        ...controls,
        topic_blocklist: blocklistDraft
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.length > 0),
      });
      setControls(next);
      setSavedAt(Date.now());
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setSaving(false);
    }
  };

  const reset = async (): Promise<void> => {
    if (saving) return;
    setSaving(true);
    setErr(null);
    try {
      const next = await api.resetFanControls(avatar, personId);
      setControls(next);
      setBlocklistDraft(next.topic_blocklist.join(", "));
      setSavedAt(Date.now());
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) return <div className="p-6 text-sm text-gray-500">loading…</div>;
  if (controls === null) return <div className="p-6 text-sm text-red-500">{err ?? "failed to load"}</div>;

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-6 max-w-2xl">
      <div className="flex items-center gap-3">
        <h2 className="text-sm font-semibold text-gray-700">Tone &amp; controls</h2>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="text-xs px-3 py-1 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:bg-gray-300"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={() => void reset()}
          disabled={saving}
          className="text-xs px-3 py-1 rounded border border-gray-300 hover:bg-gray-50 disabled:opacity-50"
        >
          Reset to defaults
        </button>
        {savedAt !== null && <span className="text-[11px] text-gray-500">saved</span>}
        {err !== null && <span className="text-[11px] text-red-500">{err}</span>}
      </div>

      <Field label="Tone preset">
        <select
          value={controls.tone}
          onChange={(e) => patch({ tone: e.target.value as FanControls["tone"] })}
          className="border border-gray-300 rounded px-2 py-1 text-sm"
        >
          {TONE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </Field>

      {controls.tone === "custom" && (
        <Field label="Custom tone description">
          <input
            type="text"
            value={controls.custom_tone}
            onChange={(e) => patch({ custom_tone: e.target.value })}
            placeholder="e.g. 'aloof but caring big-sister energy'"
            className="w-full border border-gray-300 rounded px-2 py-1 text-sm"
          />
        </Field>
      )}

      <Field label="Length preference">
        <select
          value={controls.length_pref}
          onChange={(e) => patch({ length_pref: e.target.value as FanControls["length_pref"] })}
          className="border border-gray-300 rounded px-2 py-1 text-sm"
        >
          <option value="terse">Terse (1-5 words)</option>
          <option value="normal">Normal (5-15 words)</option>
          <option value="generous">Generous (15-30 words)</option>
        </select>
      </Field>

      <Field label="Emoji budget (max per message)">
        <input
          type="number"
          min={0}
          max={5}
          value={controls.emoji_budget}
          onChange={(e) => patch({ emoji_budget: Math.max(0, Math.min(5, Number(e.target.value) || 0)) })}
          className="w-20 border border-gray-300 rounded px-2 py-1 text-sm"
        />
      </Field>

      <Field label="Conversation goal">
        <select
          value={controls.conversation_goal}
          onChange={(e) => patch({ conversation_goal: e.target.value as FanControls["conversation_goal"] })}
          className="border border-gray-300 rounded px-2 py-1 text-sm"
        >
          <option value="build_rapport">Build rapport</option>
          <option value="keep_conversation_going">Keep conversation going</option>
          <option value="keep_at_arms_length">Keep at arm's length</option>
          <option value="funnel_to_offer">Funnel to offer / merch</option>
          <option value="wind_down">Wind conversation down</option>
        </select>
      </Field>

      <Field label="Energy match">
        <select
          value={controls.energy_match}
          onChange={(e) => patch({ energy_match: e.target.value as FanControls["energy_match"] })}
          className="border border-gray-300 rounded px-2 py-1 text-sm"
        >
          <option value="match">Match their energy</option>
          <option value="one_above">One step above</option>
          <option value="one_below">One step below</option>
        </select>
      </Field>

      <Field label="Reply latency target">
        <select
          value={controls.reply_latency}
          onChange={(e) => patch({ reply_latency: e.target.value as FanControls["reply_latency"] })}
          className="border border-gray-300 rounded px-2 py-1 text-sm"
        >
          <option value="instant">Instant</option>
          <option value="minutes">Within minutes</option>
          <option value="hour">Within an hour</option>
          <option value="longer">Longer / busy</option>
        </select>
      </Field>

      <Field label="Topic blocklist (comma-separated)">
        <input
          type="text"
          value={blocklistDraft}
          onChange={(e) => setBlocklistDraft(e.target.value)}
          placeholder="e.g. money, location, ex-partner"
          className="w-full border border-gray-300 rounded px-2 py-1 text-sm"
        />
      </Field>

      <Field label="Custom instructions for this person">
        <textarea
          value={controls.custom_instructions}
          onChange={(e) => patch({ custom_instructions: e.target.value })}
          placeholder="e.g. 'always ask about her cat', 'never mention the ex'"
          className="w-full border border-gray-300 rounded px-3 py-2 text-sm h-20 resize-none"
        />
      </Field>

      <div className="space-y-2">
        <Toggle
          label="OK to address by name"
          value={controls.address_by_name}
          onChange={(v) => patch({ address_by_name: v })}
        />
        <Toggle
          label="OK for bot to send first / reach out proactively"
          value={controls.send_first_allowed}
          onChange={(v) => patch({ send_first_allowed: v })}
        />
        <Toggle
          label="Mirror their language (auto-translate if they switch)"
          value={controls.mirror_language}
          onChange={(v) => patch({ mirror_language: v })}
        />
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }): ReactElement {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-gray-600">{label}</span>
      {children}
    </label>
  );
}

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}): ReactElement {
  return (
    <label className="flex items-center gap-2 text-sm cursor-pointer">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
        className="rounded"
      />
      <span className="text-gray-700">{label}</span>
    </label>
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
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);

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
          // Only setState when the payload actually changed — otherwise the
          // 4s poll keeps creating new array references that force every
          // subtree (active fan pane, chat, approvals) to re-render and
          // flicker. Cheap shallow signature compare on stringify.
          setFans((prev) => (sameFansSignature(prev, list) ? prev : list));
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

  // Pending approvals poll — keeps the in-thread "AI suggestions" strip in
  // sync with the global queue at ~5s.
  useEffect(() => {
    if (selectedAvatar === null) {
      setApprovals([]);
      return;
    }
    let cancelled = false;
    const fetchOnce = (): void => {
      api
        .listApprovals(selectedAvatar)
        .then((list) => {
          if (cancelled) return;
          setApprovals((prev) => (sameApprovalSignature(prev, list) ? prev : list));
        })
        .catch(() => {
          if (!cancelled) setApprovals((prev) => (prev.length === 0 ? prev : []));
        });
    };
    fetchOnce();
    const id = setInterval(fetchOnce, 5_000);
    return (): void => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selectedAvatar]);

  const reloadApprovals = (): void => {
    if (selectedAvatar === null) return;
    void api
      .listApprovals(selectedAvatar)
      .then(setApprovals)
      .catch(() => {});
  };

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

  // Most-recent pending approval for the open fan, by (platform, handle).
  // Used to render the in-thread "AI suggestions" strip below the chat.
  const pendingApprovalForActive = useMemo<ApprovalRow | null>(() => {
    if (activePlatform === null || activeHandle === null) return null;
    const matches = approvals.filter(
      (a) => a.status === "pending" && a.platform === activePlatform && a.sender_handle === activeHandle,
    );
    if (matches.length === 0) return null;
    matches.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return matches[0] ?? null;
  }, [approvals, activePlatform, activeHandle]);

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
          // Only replace state when content actually changed — otherwise the
          // 4s poll re-creates message arrays and the chat tab flickers /
          // jumps scroll on every tick.
          setThreadDoc((prev) => (sameThreadSignature(prev, doc) ? prev : doc));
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
              {(["chat", ...READONLY_TABS, "notes", "context", "controls"] as const).map((t) => (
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
            ) : rightTab === "controls" ? (
              <ControlsPane avatar={selectedAvatar} personId={active.person_id} />
            ) : rightTab !== "chat" ? (
              <ReadOnlyPane avatar={selectedAvatar} personId={active.person_id} tab={rightTab} />
            ) : (
              <ChatTab
                avatar={selectedAvatar}
                platform={activePlatform}
                handle={activeHandle}
                participantName={participantName}
                threadDoc={threadDoc}
                threadLoaded={threadLoaded}
                pendingApproval={pendingApprovalForActive}
                onApprovalChange={reloadApprovals}
              />
            )}
          </>
        )}
      </section>
    </div>
  );
}

interface ChatTabProps {
  avatar: string;
  platform: string | null;
  handle: string | null;
  participantName: string;
  threadDoc: ScrapedThreadDoc | null;
  threadLoaded: boolean;
  pendingApproval: ApprovalRow | null;
  onApprovalChange: () => void;
}

function ChatTab({
  avatar,
  platform,
  handle,
  participantName,
  threadDoc,
  threadLoaded,
  pendingApproval,
  onApprovalChange,
}: ChatTabProps): ReactElement {
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-2">
        {!threadLoaded ? (
          <div className="text-sm text-gray-500">loading…</div>
        ) : threadDoc === null || threadDoc.messages.length === 0 ? (
          <div className="text-sm text-gray-500">No messages logged for this thread yet.</div>
        ) : (
          <ChatBubbles messages={threadDoc.messages} />
        )}
      </div>
      {pendingApproval !== null ? (
        <PendingApprovalStrip avatar={avatar} approval={pendingApproval} onChange={onApprovalChange} />
      ) : (
        <GenerateSuggestionsBar
          avatar={avatar}
          platform={platform}
          handle={handle}
          onGenerated={onApprovalChange}
        />
      )}
      <ChatComposer
        avatar={avatar}
        platform={platform}
        handle={handle}
        participantName={participantName}
        onSent={onApprovalChange}
      />
    </div>
  );
}

interface GenerateSuggestionsBarProps {
  avatar: string;
  platform: string | null;
  handle: string | null;
  onGenerated: () => void;
}

function GenerateSuggestionsBar({
  avatar,
  platform,
  handle,
  onGenerated,
}: GenerateSuggestionsBarProps): ReactElement {
  const [generating, setGenerating] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const generate = async (): Promise<void> => {
    if (platform === null || handle === null || generating) return;
    setGenerating(true);
    setErr(null);
    try {
      await api.generateApproval(avatar, platform, handle);
      onGenerated();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErr(msg.includes("already_pending") ? "Already generating — refresh in a moment." : msg);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="border-t border-gray-200 bg-gray-50 px-6 py-2 flex items-center gap-3">
      <button
        type="button"
        onClick={() => void generate()}
        disabled={platform === null || handle === null || generating}
        className="text-xs px-3 py-1.5 bg-white border border-gray-300 rounded hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
        title="Force-generate 5 AI suggestions for this thread"
      >
        {generating && (
          <span
            aria-hidden
            className="inline-block w-3 h-3 rounded-full border-2 border-gray-300 border-t-blue-600 animate-spin"
          />
        )}
        <span>{generating ? "Generating 5 suggestions…" : "Generate AI suggestions"}</span>
      </button>
      {err !== null && <span className="text-[11px] text-gray-500">{err}</span>}
    </div>
  );
}

function ChatBubbles({ messages }: { messages: ScrapedThreadMessage[] }): ReactElement {
  return (
    <>
      {groupByTsLabel(messages).map((group, gi) => (
        <div key={`group-${gi}`} className="space-y-2">
          {group.ts_label !== null && group.ts_label !== "" && (
            <div className="flex justify-center my-3">
              <span className="text-[11px] text-gray-400 uppercase tracking-wide">{group.ts_label}</span>
            </div>
          )}
          {group.items.map((m) => {
            const hasText = m.text.length > 0;
            const hasImage = m.image_url !== undefined && m.image_url.length > 0;
            return (
              <div key={m.message_id} className={`flex ${m.dir === "out" ? "justify-end" : "justify-start"}`}>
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
      ))}
    </>
  );
}

interface PendingApprovalStripProps {
  avatar: string;
  approval: ApprovalRow;
  onChange: () => void;
}

function PendingApprovalStrip({ avatar, approval, onChange }: PendingApprovalStripProps): ReactElement {
  const [showPromptFor, setShowPromptFor] = useState<number | null>(null);
  const [picking, setPicking] = useState<number | null>(null);
  const [remark, setRemark] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [markDone, setMarkDone] = useState(false);

  const pick = async (idx: number): Promise<void> => {
    if (picking !== null) return;
    setPicking(idx);
    setError(null);
    try {
      await api.pickApproval(avatar, approval.id, idx, remark.trim(), { mark_done: markDone });
      setRemark("");
      setShowPromptFor(null);
      setMarkDone(false);
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPicking(null);
    }
  };

  const dismiss = async (): Promise<void> => {
    if (!confirm("Dismiss these AI suggestions? Operator can still chat manually.")) return;
    try {
      await api.dismissApproval(avatar, approval.id);
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="border-t border-amber-200 bg-amber-50/40 px-6 py-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
          AI suggested replies · pick one to send
        </div>
        <button onClick={() => void dismiss()} className="text-[10px] text-gray-500 hover:text-red-700">
          Dismiss suggestions
        </button>
      </div>
      <input
        type="text"
        value={remark}
        onChange={(e) => setRemark(e.target.value)}
        placeholder="Optional remark — why this one?"
        className="w-full border border-gray-300 rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
      />
      <label className="flex items-center gap-2 text-[11px] text-amber-900 select-none cursor-pointer">
        <input
          type="checkbox"
          checked={markDone}
          onChange={(e) => setMarkDone(e.target.checked)}
          className="rounded border-amber-400"
        />
        <span>Mark conversation as Done after sending (archives in Business Suite + closes worker tab)</span>
      </label>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
        {approval.candidates.map((c, i) => (
          <CandidateCard
            key={i}
            candidate={c}
            showPrompt={showPromptFor === i}
            onTogglePrompt={() => setShowPromptFor(showPromptFor === i ? null : i)}
            onPick={() => void pick(i)}
            picking={picking === i}
            disabled={picking !== null && picking !== i}
            pickLabel="Send this"
          />
        ))}
      </div>
      {error !== null && (
        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1">{error}</div>
      )}
    </div>
  );
}

interface ChatComposerProps {
  avatar: string;
  platform: string | null;
  handle: string | null;
  participantName: string;
  onSent: () => void;
}

function ChatComposer({
  avatar,
  platform,
  handle,
  participantName,
  onSent,
}: ChatComposerProps): ReactElement {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [okPing, setOkPing] = useState(false);

  const canSend = platform !== null && handle !== null && text.trim().length > 0 && !sending;

  const send = async (): Promise<void> => {
    if (!canSend || platform === null || handle === null) return;
    setSending(true);
    setErr(null);
    setOkPing(false);
    try {
      await api.sendDm(avatar, platform, handle, text.trim());
      setText("");
      setOkPing(true);
      onSent();
      setTimeout(() => setOkPing(false), 2000);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="border-t border-gray-200 bg-white px-6 py-3">
      <div className="flex gap-2">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={
            platform === null || handle === null
              ? "Open a thread to chat"
              : `Reply to ${participantName} directly…`
          }
          disabled={platform === null || handle === null || sending}
          className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100"
        />
        <button
          onClick={() => void send()}
          disabled={!canSend}
          className="px-4 py-2 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-gray-700 disabled:bg-gray-300 disabled:cursor-not-allowed"
        >
          {sending ? "Sending…" : "Send"}
        </button>
      </div>
      {err !== null && (
        <div className="mt-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1">
          {err}
        </div>
      )}
      {okPing && <div className="mt-2 text-xs text-emerald-700">Sent — extension will type it into BS.</div>}
    </div>
  );
}
