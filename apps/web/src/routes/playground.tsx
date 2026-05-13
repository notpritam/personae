// apps/web/src/routes/playground.tsx
// Operator-facing AI training playground. Pick a fan from the left rail,
// type a message AS them, generate 5 candidate replies (5 distinct style
// lenses), click the best one + optionally write a remark explaining why.
// Each pick logs to learnings.jsonl and fires the rule-proposer in the
// background — new proposed rules show up under /rules for approval.
//
// Per-fan session persistence: switching fans preserves each fan's history,
// drafted input, current candidates, remark draft, and prompt-drawer state.
// Only the "Reset session" button on the active fan clears their entry.
// Long-running claude calls also keep their loading state per-fan, so you
// can start a generation, switch to another fan, come back and pick up.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { useOutletContext } from "react-router-dom";
import {
  api,
  type FanListEntry,
  type LensName,
  type PlaygroundTurn,
  type ReplyCandidate,
} from "../lib/api.js";
import { cn } from "../lib/cn.js";

interface ShellContext {
  selectedAvatar: string | null;
}

interface ChatTurn extends PlaygroundTurn {
  picked_lens?: LensName;
}

interface FanSession {
  history: ChatTurn[];
  input: string;
  candidates: ReplyCandidate[];
  showPromptFor: number | null;
  remark: string;
  pickingIndex: number | null;
  loading: boolean;
  error: string | null;
  pickedToast: string | null;
}

const EMPTY_SESSION: FanSession = {
  history: [],
  input: "",
  candidates: [],
  showPromptFor: null,
  remark: "",
  pickingIndex: null,
  loading: false,
  error: null,
  pickedToast: null,
};

const LENS_LABEL: Record<LensName, string> = {
  direct: "Direct",
  curious: "Curious",
  warm: "Warm",
  playful: "Playful",
  extra_concise: "Extra concise",
};

const LENS_COLOR: Record<LensName, string> = {
  direct: "border-slate-400 bg-slate-50",
  curious: "border-amber-400 bg-amber-50",
  warm: "border-rose-400 bg-rose-50",
  playful: "border-violet-400 bg-violet-50",
  extra_concise: "border-emerald-400 bg-emerald-50",
};

function relativeTime(iso: string | undefined): string {
  if (!iso) return "—";
  const diffSec = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return `${diffSec}s`;
  if (diffSec < 3600) return `${Math.round(diffSec / 60)}m`;
  if (diffSec < 86_400) return `${Math.round(diffSec / 3600)}h`;
  return `${Math.round(diffSec / 86_400)}d`;
}

export function Playground(): ReactElement {
  const { selectedAvatar } = useOutletContext<ShellContext>();
  const [fans, setFans] = useState<FanListEntry[]>([]);
  const [selectedFan, setSelectedFan] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [sessions, setSessions] = useState<Record<string, FanSession>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (selectedAvatar === null) {
      setFans([]);
      return;
    }
    void api
      .listFans(selectedAvatar)
      .then(setFans)
      .catch(() => setFans([]));
  }, [selectedAvatar]);

  const current: FanSession =
    selectedFan !== null && sessions[selectedFan] !== undefined ? sessions[selectedFan]! : EMPTY_SESSION;

  // Auto-scroll on session content changes for the current fan.
  useEffect(() => {
    const el = scrollRef.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [current.history, current.candidates, current.loading]);

  const activeFan = useMemo(() => fans.find((f) => f.person_id === selectedFan) ?? null, [fans, selectedFan]);

  const filteredFans = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (q.length === 0) return fans;
    return fans.filter((f) => {
      if ((f.profile.display_name ?? "").toLowerCase().includes(q)) return true;
      return f.identities.some((id) => id.handle.toLowerCase().includes(q));
    });
  }, [fans, filter]);

  // Patch a single fan's session. Functional updater so multiple in-flight
  // patches compose safely.
  const patchSession = useCallback(
    (personId: string, patch: Partial<FanSession> | ((prev: FanSession) => Partial<FanSession>)): void => {
      setSessions((prev) => {
        const previousForFan = prev[personId] ?? EMPTY_SESSION;
        const resolved = typeof patch === "function" ? patch(previousForFan) : patch;
        return { ...prev, [personId]: { ...previousForFan, ...resolved } };
      });
    },
    [],
  );

  const generate = useCallback(async (): Promise<void> => {
    if (selectedAvatar === null || selectedFan === null) return;
    const session = sessions[selectedFan] ?? EMPTY_SESSION;
    const text = session.input.trim();
    if (text.length === 0 || session.loading) return;

    const nextHistory: ChatTurn[] = [...session.history, { role: "user", text }];
    patchSession(selectedFan, {
      input: "",
      remark: "",
      showPromptFor: null,
      pickedToast: null,
      error: null,
      history: nextHistory,
      candidates: [],
      loading: true,
    });

    try {
      const result = await api.playgroundCandidates(
        selectedAvatar,
        selectedFan,
        nextHistory.map(({ role, text: t }) => ({ role, text: t })),
      );
      patchSession(selectedFan, { candidates: result.candidates, loading: false });
    } catch (err) {
      patchSession(selectedFan, {
        error: err instanceof Error ? err.message : String(err),
        loading: false,
      });
    }
  }, [selectedAvatar, selectedFan, sessions, patchSession]);

  const pick = async (index: number): Promise<void> => {
    if (selectedAvatar === null || selectedFan === null) return;
    const session = sessions[selectedFan] ?? EMPTY_SESSION;
    if (session.pickingIndex !== null) return;
    const chosen = session.candidates[index];
    if (!chosen) return;
    patchSession(selectedFan, { pickingIndex: index });

    try {
      const lastUserMessage = [...session.history].reverse().find((h) => h.role === "user")?.text;
      await api.playgroundPick(selectedAvatar, {
        person_id: selectedFan,
        candidates: session.candidates,
        picked_index: index,
        remark: session.remark.trim(),
        ...(lastUserMessage !== undefined ? { fan_message: lastUserMessage } : {}),
      });
      const assistantTurn: ChatTurn = {
        role: "assistant",
        text: chosen.text,
        picked_lens: chosen.lens,
      };
      patchSession(selectedFan, (prev) => ({
        history: [...prev.history, assistantTurn],
        candidates: [],
        remark: "",
        showPromptFor: null,
        pickingIndex: null,
        pickedToast: "Pick logged. Proposed rules will appear under /rules.",
      }));
    } catch (err) {
      patchSession(selectedFan, {
        error: err instanceof Error ? err.message : String(err),
        pickingIndex: null,
      });
    }
  };

  const regenerate = (): void => {
    if (selectedAvatar === null || selectedFan === null) return;
    const session = sessions[selectedFan] ?? EMPTY_SESSION;
    if (session.history.length === 0 || session.loading) return;
    patchSession(selectedFan, {
      candidates: [],
      loading: true,
      showPromptFor: null,
      error: null,
    });
    void api
      .playgroundCandidates(
        selectedAvatar,
        selectedFan,
        session.history.map(({ role, text }) => ({ role, text })),
      )
      .then((r) => patchSession(selectedFan, { candidates: r.candidates, loading: false }))
      .catch((err) =>
        patchSession(selectedFan, {
          error: err instanceof Error ? err.message : String(err),
          loading: false,
        }),
      );
  };

  const resetSession = (): void => {
    if (selectedFan === null) return;
    setSessions((prev) => {
      const next = { ...prev };
      delete next[selectedFan];
      return next;
    });
  };

  if (selectedAvatar === null) {
    return <div className="p-6 text-sm text-gray-500">Select an avatar to use the playground.</div>;
  }

  return (
    <div className="flex h-screen bg-gray-50">
      <aside className="w-72 border-r border-gray-200 bg-white flex flex-col">
        <div className="px-4 py-3 border-b border-gray-100">
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Roleplay as</div>
          <div className="text-sm font-medium text-gray-900 mt-0.5">
            {filteredFans.length} {filteredFans.length === 1 ? "person" : "people"}
          </div>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter…"
            className="mt-2 w-full border border-gray-200 rounded px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
        <div className="flex-1 overflow-y-auto">
          {filteredFans.length === 0 && (
            <div className="p-4 text-xs text-gray-500 italic">No fans match.</div>
          )}
          {filteredFans.map((f) => {
            const sessionForFan = sessions[f.person_id];
            const hasSession =
              sessionForFan !== undefined &&
              (sessionForFan.history.length > 0 ||
                sessionForFan.candidates.length > 0 ||
                sessionForFan.input.length > 0);
            const isLoading = sessionForFan?.loading === true;
            return (
              <button
                key={f.person_id}
                onClick={() => setSelectedFan(f.person_id)}
                className={cn(
                  "w-full text-left px-4 py-3 border-b border-gray-100 flex gap-3 items-start transition-colors",
                  f.person_id === selectedFan ? "bg-blue-50" : "hover:bg-gray-50",
                )}
              >
                {f.profile.avatar_url !== undefined ? (
                  <img
                    src={f.profile.avatar_url}
                    alt=""
                    className="w-9 h-9 rounded-full flex-shrink-0 bg-gray-200 object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full flex-shrink-0 bg-gradient-to-br from-gray-300 to-gray-400 flex items-center justify-center text-white text-sm font-medium">
                    {(f.profile.display_name ?? "?").charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-gray-900 truncate flex items-center gap-1.5">
                    <span className="truncate">{f.profile.display_name ?? f.person_id.slice(0, 12)}</span>
                    {hasSession && (
                      <span
                        className="flex-shrink-0 w-1.5 h-1.5 rounded-full bg-blue-500"
                        title="Has active playground session"
                      />
                    )}
                    {isLoading && (
                      <span
                        className="flex-shrink-0 w-3 h-3 rounded-full border-2 border-gray-300 border-t-blue-600 animate-spin"
                        title="Generating candidates"
                      />
                    )}
                  </div>
                  <div className="text-xs text-gray-500 truncate">
                    {f.profile.msg_count ?? 0} msgs · {relativeTime(f.profile.last_seen_ts)} ago
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0">
        {activeFan === null ? (
          <div className="flex-1 flex items-center justify-center text-sm text-gray-500">
            ← Pick someone to roleplay as
          </div>
        ) : (
          <>
            <header className="px-6 py-3 border-b border-gray-200 bg-white flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-gray-900">
                  {activeFan.profile.display_name ?? activeFan.person_id}
                </div>
                <div className="text-xs text-gray-500">
                  You type AS them. The AI generates 5 candidate replies. Pick one to train.
                </div>
              </div>
              <button
                onClick={resetSession}
                disabled={
                  current.history.length === 0 &&
                  current.candidates.length === 0 &&
                  current.input.length === 0
                }
                className="text-xs text-gray-600 px-3 py-1.5 border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Reset session
              </button>
            </header>

            <div ref={scrollRef} className="flex-1 overflow-y-auto">
              <div className="max-w-3xl mx-auto px-6 py-4 space-y-3">
                {current.history.length === 0 && current.candidates.length === 0 && !current.loading && (
                  <div className="text-sm text-gray-500 italic text-center mt-12">
                    Start by typing a message as {activeFan.profile.display_name ?? "this fan"}.
                  </div>
                )}
                {current.history.map((m, i) => (
                  <HistoryBubble key={i} turn={m} />
                ))}
                {current.loading && (
                  <div className="flex justify-start">
                    <div className="px-3 py-2 rounded-lg bg-gray-100 text-gray-500 text-sm italic">
                      Generating 5 candidates…
                    </div>
                  </div>
                )}
                {current.candidates.length > 0 && !current.loading && selectedFan !== null && (
                  <div className="space-y-3 mt-4">
                    <div className="flex items-center justify-between">
                      <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                        Pick one to send + log
                      </div>
                      <button
                        onClick={regenerate}
                        className="text-xs text-gray-600 px-3 py-1 border border-gray-300 rounded hover:bg-gray-50"
                      >
                        Regenerate
                      </button>
                    </div>
                    <textarea
                      value={current.remark}
                      onChange={(e) => patchSession(selectedFan, { remark: e.target.value })}
                      placeholder="Optional: why are you about to pick what you pick? (e.g. 'too eager', 'wrong tone for this person')"
                      className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm h-16 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {current.candidates.map((c, i) => (
                        <CandidateCard
                          key={i}
                          candidate={c}
                          index={i}
                          showPrompt={current.showPromptFor === i}
                          onTogglePrompt={() =>
                            patchSession(selectedFan, {
                              showPromptFor: current.showPromptFor === i ? null : i,
                            })
                          }
                          onPick={() => void pick(i)}
                          picking={current.pickingIndex === i}
                          disabled={current.pickingIndex !== null && current.pickingIndex !== i}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {current.pickedToast !== null && (
                  <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-3 py-2">
                    {current.pickedToast}
                  </div>
                )}
                {current.error !== null && (
                  <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
                    {current.error}
                  </div>
                )}
              </div>
            </div>

            <div className="border-t border-gray-200 bg-white px-6 py-3">
              <div className="max-w-3xl mx-auto flex gap-2">
                <input
                  className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  type="text"
                  placeholder={`Message as ${activeFan.profile.display_name ?? "them"}…`}
                  value={current.input}
                  onChange={(e) => {
                    if (selectedFan !== null) patchSession(selectedFan, { input: e.target.value });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void generate();
                    }
                  }}
                  disabled={current.loading || current.candidates.length > 0}
                />
                <button
                  onClick={() => void generate()}
                  disabled={
                    current.loading || current.input.trim().length === 0 || current.candidates.length > 0
                  }
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed"
                >
                  Generate 5
                </button>
              </div>
              {current.candidates.length > 0 && (
                <div className="text-[11px] text-gray-500 text-center mt-2 max-w-3xl mx-auto">
                  Pick a card above to send the reply and log the training event — then you can send the next
                  message.
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function HistoryBubble({ turn }: { turn: ChatTurn }): ReactElement {
  const isUser = turn.role === "user";
  return (
    <div className={isUser ? "flex justify-end" : "flex justify-start"}>
      <div className="max-w-[80%] flex flex-col gap-1">
        <div
          className={cn(
            "px-3 py-2 rounded-2xl whitespace-pre-wrap text-sm",
            isUser
              ? "bg-blue-600 text-white rounded-br-md"
              : "bg-white border border-gray-200 text-gray-900 rounded-bl-md",
          )}
        >
          {turn.text}
        </div>
        {!isUser && turn.picked_lens !== undefined && (
          <span className="self-start text-[10px] uppercase tracking-wide text-gray-400">
            picked: {LENS_LABEL[turn.picked_lens]}
          </span>
        )}
      </div>
    </div>
  );
}

interface CandidateCardProps {
  candidate: ReplyCandidate;
  index: number;
  showPrompt: boolean;
  onTogglePrompt: () => void;
  onPick: () => void;
  picking: boolean;
  disabled: boolean;
}

function CandidateCard({
  candidate,
  showPrompt,
  onTogglePrompt,
  onPick,
  picking,
  disabled,
}: CandidateCardProps): ReactElement {
  const hasError = candidate.error !== undefined;
  return (
    <div
      className={cn(
        "rounded-xl border-2 p-3 flex flex-col gap-2 transition-shadow",
        LENS_COLOR[candidate.lens],
        disabled && "opacity-50",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-600">
          {LENS_LABEL[candidate.lens]}
        </span>
        <button
          onClick={onTogglePrompt}
          className="text-[10px] text-gray-500 hover:text-gray-800 underline underline-offset-2"
        >
          {showPrompt ? "hide prompt" : "view prompt"}
        </button>
      </div>
      <div className="text-sm text-gray-900 whitespace-pre-wrap min-h-[2.5rem]">
        {hasError ? (
          <span className="text-red-600 italic text-xs">error: {candidate.error}</span>
        ) : (
          candidate.text
        )}
      </div>
      {showPrompt && (
        <pre className="mt-1 p-2 bg-gray-900 text-gray-100 text-[10px] rounded overflow-x-auto whitespace-pre-wrap font-mono max-h-64 overflow-y-auto">
          {candidate.prompt}
        </pre>
      )}
      <button
        onClick={onPick}
        disabled={hasError || picking || disabled}
        className="self-end text-xs px-3 py-1.5 bg-gray-900 text-white rounded hover:bg-gray-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
      >
        {picking ? "Picking…" : "Pick this"}
      </button>
    </div>
  );
}
