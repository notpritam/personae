// apps/web/src/components/chat-panel.tsx
// Interactive Claude chat panel for the avatar wizard's Backstory step.
// Operator iterates with Claude on a structured draft (backstory + family + what_they_do_online).
// "Use this draft" applies the latest draft to the wizard form fields.
// Parent can also push a message in via the imperative `sendUserMessage` handle —
// used by the wizard's "Send notes to Claude" shortcut.

import { forwardRef, memo, useEffect, useImperativeHandle, useRef, useState, type ReactElement } from "react";
import { api } from "../lib/api.js";

export interface BackstoryDraft {
  backstory: string;
  family: string;
  what_they_do_online: string;
}

export interface ChatPanelHandle {
  sendUserMessage: (content: string) => void;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface ChatPanelProps {
  name: string;
  tagline: string;
  onApply: (draft: BackstoryDraft) => void;
}

const SEED_USER_MESSAGE = "Draft an initial backstory.";

function ChatPanelImpl(
  { name, tagline, onApply }: ChatPanelProps,
  ref: React.Ref<ChatPanelHandle>,
): ReactElement {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [currentDraft, setCurrentDraft] = useState<BackstoryDraft | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seededRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const loadingRef = useRef(false);

  // Keep refs in sync each render so the imperative handle reads latest state.
  messagesRef.current = messages;
  loadingRef.current = loading;

  // Send a user message + the full prior history, append the response.
  const sendTurn = async (history: ChatMessage[], userContent: string): Promise<void> => {
    setLoading(true);
    setError(null);
    const nextHistory: ChatMessage[] = [...history, { role: "user", content: userContent }];
    setMessages(nextHistory);
    try {
      const result = await api.generateBackstoryChat({ name, tagline, messages: nextHistory });
      setMessages([...nextHistory, { role: "assistant", content: result.message }]);
      setCurrentDraft(result.draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      // Roll back the optimistic user message so the operator can retry.
      setMessages(history);
    } finally {
      setLoading(false);
    }
  };

  // Imperative handle so the wizard can push a message in from the form-side button.
  useImperativeHandle(
    ref,
    () => ({
      sendUserMessage: (content: string): void => {
        const trimmed = content.trim();
        if (trimmed.length === 0 || loadingRef.current) return;
        void sendTurn(messagesRef.current, trimmed);
      },
    }),
    // sendTurn closes over name/tagline; rebuild handle when those change so the
    // outbound message is parameterized by the current avatar identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [name, tagline],
  );

  // Auto-seed an initial draft when the panel mounts (once).
  useEffect(() => {
    if (seededRef.current) return;
    seededRef.current = true;
    void sendTurn([], SEED_USER_MESSAGE);
    // We intentionally only run this once on mount; name/tagline changes won't reseed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-scroll to the latest message.
  useEffect(() => {
    const el = scrollRef.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  const onSend = (): void => {
    const trimmed = input.trim();
    if (trimmed.length === 0 || loading) return;
    setInput("");
    void sendTurn(messages, trimmed);
  };

  const onApplyClick = (): void => {
    if (currentDraft === null) return;
    onApply(currentDraft);
  };

  const canApply = currentDraft !== null && !loading;

  return (
    <div className="flex flex-col border rounded bg-white h-[32rem] lg:h-auto lg:min-h-[32rem]">
      <div className="px-3 py-2 border-b bg-gray-50 text-sm font-medium">
        Chat with Claude
        <span className="ml-2 text-xs text-gray-500 font-normal">
          Iterate on the draft — try "make it grittier" or "add a sister in Berlin".
        </span>
      </div>
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-3 text-sm">
        {messages.length === 0 && !loading && <div className="text-gray-500 italic">Starting a draft…</div>}
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div
              className={
                m.role === "user"
                  ? "max-w-[85%] px-3 py-2 rounded-lg bg-blue-600 text-white whitespace-pre-wrap"
                  : "max-w-[85%] px-3 py-2 rounded-lg bg-gray-100 text-gray-900 whitespace-pre-wrap"
              }
            >
              {m.content}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="px-3 py-2 rounded-lg bg-gray-100 text-gray-500 italic">Thinking…</div>
          </div>
        )}
        {error !== null && (
          <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">
            Chat failed: {error}
          </div>
        )}
      </div>
      {currentDraft !== null && (
        <div className="px-3 py-2 border-t bg-blue-50 text-xs">
          <div className="font-medium text-gray-700 mb-1">Latest draft preview</div>
          <div className="space-y-1 text-gray-800">
            <div>
              <span className="font-medium">Backstory:</span> {currentDraft.backstory}
            </div>
            <div>
              <span className="font-medium">Family:</span> {currentDraft.family}
            </div>
            <div>
              <span className="font-medium">Online:</span> {currentDraft.what_they_do_online}
            </div>
          </div>
        </div>
      )}
      <div className="p-3 border-t space-y-2">
        <div className="flex gap-2">
          <input
            className="flex-1 border rounded px-3 py-2 text-sm"
            type="text"
            placeholder="Ask Claude to tweak the draft…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onSend();
              }
            }}
            disabled={loading}
          />
          <button
            className="px-3 py-2 bg-gray-800 text-white rounded text-sm disabled:bg-gray-300"
            onClick={onSend}
            disabled={loading || input.trim().length === 0}
          >
            Send
          </button>
        </div>
        <button
          className="w-full px-3 py-2 bg-blue-600 text-white rounded text-sm disabled:bg-gray-300"
          onClick={onApplyClick}
          disabled={!canApply}
        >
          {currentDraft === null ? "Use this draft (waiting for first draft)" : "Use this draft"}
        </button>
      </div>
    </div>
  );
}

const ChatPanelForwarded = forwardRef(ChatPanelImpl);
export const ChatPanel = memo(ChatPanelForwarded);
ChatPanel.displayName = "ChatPanel";
