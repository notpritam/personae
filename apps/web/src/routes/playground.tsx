// apps/web/src/routes/playground.tsx
// Operator-facing AI playground. Pick a fan from the left rail, type messages
// AS that fan from the right pane, and watch the avatar's AI reply land in
// real time. Stateless — does NOT persist anything. The exact prompt that
// produced each reply is exposed in a collapsible drawer for debugging.

import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { useOutletContext } from "react-router-dom";
import { api, type FanListEntry, type PlaygroundTurn } from "../lib/api.js";
import { cn } from "../lib/cn.js";

interface ShellContext {
  selectedAvatar: string | null;
}

interface SessionMessage extends PlaygroundTurn {
  prompt?: string;
  error?: string;
}

function relativeTime(iso: string | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  const diffSec = Math.round((Date.now() - then) / 1000);
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.round(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.round(diffSec / 3600)}h ago`;
  return `${Math.round(diffSec / 86_400)}d ago`;
}

export function Playground(): ReactElement {
  const { selectedAvatar } = useOutletContext<ShellContext>();
  const [fans, setFans] = useState<FanListEntry[]>([]);
  const [selectedFan, setSelectedFan] = useState<string | null>(null);
  const [session, setSession] = useState<SessionMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPromptIndex, setShowPromptIndex] = useState<number | null>(null);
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

  useEffect(() => {
    setSession([]);
    setShowPromptIndex(null);
  }, [selectedFan]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [session, loading]);

  const activeFan = useMemo(() => fans.find((f) => f.person_id === selectedFan) ?? null, [fans, selectedFan]);

  const send = async (): Promise<void> => {
    if (selectedAvatar === null || selectedFan === null) return;
    const text = input.trim();
    if (text.length === 0 || loading) return;
    setInput("");

    const userTurn: SessionMessage = { role: "user", text };
    const optimistic = [...session, userTurn];
    setSession(optimistic);
    setLoading(true);

    try {
      const result = await api.playgroundReply(
        selectedAvatar,
        selectedFan,
        optimistic.map(({ role, text: t }) => ({ role, text: t })),
      );
      const assistantTurn: SessionMessage = {
        role: "assistant",
        text: result.reply,
        prompt: result.prompt,
      };
      setSession([...optimistic, assistantTurn]);
    } catch (err) {
      const errorTurn: SessionMessage = {
        role: "assistant",
        text: "",
        error: err instanceof Error ? err.message : String(err),
      };
      setSession([...optimistic, errorTurn]);
    } finally {
      setLoading(false);
    }
  };

  const resetSession = (): void => {
    setSession([]);
    setShowPromptIndex(null);
  };

  if (selectedAvatar === null) {
    return <div className="p-6 text-sm text-gray-500">Select an avatar to use the playground.</div>;
  }

  return (
    <div className="flex h-screen bg-gray-50">
      {/* Left rail — fan picker */}
      <aside className="w-72 border-r border-gray-200 bg-white flex flex-col">
        <div className="px-4 py-3 border-b border-gray-100">
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Roleplay as</div>
          <div className="text-sm font-medium text-gray-900 mt-0.5">
            {fans.length} known {fans.length === 1 ? "person" : "people"}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {fans.length === 0 && (
            <div className="p-4 text-xs text-gray-500 italic">
              No fans yet. Enable the extension and wait for the first scrape.
            </div>
          )}
          {fans.map((f) => (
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
                <div className="text-sm font-medium text-gray-900 truncate">
                  {f.profile.display_name ?? f.person_id.slice(0, 12)}
                </div>
                <div className="text-xs text-gray-500 truncate">
                  {f.profile.msg_count ?? 0} msgs · {relativeTime(f.profile.last_seen_ts)}
                </div>
              </div>
            </button>
          ))}
        </div>
      </aside>

      {/* Right pane — chat */}
      <main className="flex-1 flex flex-col">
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
                  You are typing AS them; the avatar's AI is replying.
                </div>
              </div>
              <button
                onClick={resetSession}
                disabled={session.length === 0}
                className="text-xs text-gray-600 px-3 py-1.5 border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Reset session
              </button>
            </header>

            <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
              {session.length === 0 && (
                <div className="text-sm text-gray-500 italic text-center mt-12">
                  Start the conversation — type below as if you were{" "}
                  {activeFan.profile.display_name ?? "this person"}.
                </div>
              )}
              {session.map((m, i) => (
                <Bubble
                  key={i}
                  message={m}
                  index={i}
                  showPrompt={showPromptIndex === i}
                  onToggle={() => setShowPromptIndex(showPromptIndex === i ? null : i)}
                />
              ))}
              {loading && (
                <div className="flex justify-start">
                  <div className="px-3 py-2 rounded-lg bg-gray-100 text-gray-500 text-sm italic">
                    Thinking…
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-gray-200 bg-white px-6 py-3">
              <div className="flex gap-2">
                <input
                  className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  type="text"
                  placeholder={`Message as ${activeFan.profile.display_name ?? "them"}…`}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  disabled={loading}
                />
                <button
                  onClick={() => void send()}
                  disabled={loading || input.trim().length === 0}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed"
                >
                  Send
                </button>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

interface BubbleProps {
  message: SessionMessage;
  index: number;
  showPrompt: boolean;
  onToggle: () => void;
}

function Bubble({ message, showPrompt, onToggle }: BubbleProps): ReactElement {
  const isUser = message.role === "user";
  if (message.error !== undefined) {
    return (
      <div className="flex justify-start">
        <div className="max-w-[80%] px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          AI call failed: {message.error}
        </div>
      </div>
    );
  }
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
          {message.text}
        </div>
        {!isUser && message.prompt !== undefined && (
          <button
            onClick={onToggle}
            className="self-start text-[11px] text-gray-500 hover:text-gray-800 underline underline-offset-2"
          >
            {showPrompt ? "Hide prompt" : "View prompt"}
          </button>
        )}
        {!isUser && showPrompt && message.prompt !== undefined && (
          <pre className="self-start max-w-[100%] mt-1 p-3 bg-gray-900 text-gray-100 text-[11px] rounded-lg overflow-x-auto whitespace-pre-wrap font-mono">
            {message.prompt}
          </pre>
        )}
      </div>
    </div>
  );
}
