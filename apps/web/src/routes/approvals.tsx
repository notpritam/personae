// apps/web/src/routes/approvals.tsx
// Real-DM approvals queue. Each pending inbound DM stages 5 candidate
// replies (generated server-side when auto_reply is off). The operator
// picks one to send; the pick also feeds the same training loop as the
// playground (LearningEvent + rule-proposer).
//
// Layout: one collapsed card per pending DM. Click to expand the 5
// candidates inline, optionally write a remark, then click "Send this"
// on the chosen card. The reply is pushed to the extension and the row
// disappears from the pending list.

import { useCallback, useEffect, useState, type ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { CandidateCard } from "../components/candidate-card.js";
import { api, type ApprovalRow } from "../lib/api.js";
import { cn } from "../lib/cn.js";

function relativeTime(iso: string | undefined): string {
  if (!iso) return "—";
  const diffSec = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.round(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.round(diffSec / 3600)}h ago`;
  return `${Math.round(diffSec / 86_400)}d ago`;
}

interface RowState {
  expanded: boolean;
  showPromptFor: number | null;
  remark: string;
  picking: number | null;
  error: string | null;
}

const EMPTY_ROW_STATE: RowState = {
  expanded: false,
  showPromptFor: null,
  remark: "",
  picking: null,
  error: null,
};

export function Approvals(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const [rows, setRows] = useState<ApprovalRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [state, setState] = useState<Record<string, RowState>>({});
  const [backfilling, setBackfilling] = useState(false);
  const [backfillMsg, setBackfillMsg] = useState<string | null>(null);

  const reload = useCallback((): void => {
    if (selectedAvatar === null) return;
    void api
      .listApprovals(selectedAvatar)
      .then((list) => {
        // Equality check so the 10s poll doesn't blow away expanded rows
        // and reset per-row state when the data hasn't changed.
        setRows((prev) => {
          if (prev.length !== list.length) return list;
          for (let i = 0; i < prev.length; i++) {
            if (prev[i]!.id !== list[i]!.id) return list;
            if (prev[i]!.status !== list[i]!.status) return list;
          }
          return prev;
        });
        setLoaded(true);
      })
      .catch(() => {
        setRows((prev) => (prev.length === 0 ? prev : []));
        setLoaded(true);
      });
  }, [selectedAvatar]);

  useEffect(() => {
    setLoaded(false);
    reload();
    // Poll every 10s — new inbound DMs stage candidates async.
    const id = setInterval(reload, 10_000);
    return (): void => clearInterval(id);
  }, [reload]);

  const patchRow = (id: string, patch: Partial<RowState>): void => {
    setState((prev) => ({ ...prev, [id]: { ...(prev[id] ?? EMPTY_ROW_STATE), ...patch } }));
  };

  const pick = async (row: ApprovalRow, idx: number): Promise<void> => {
    if (selectedAvatar === null) return;
    const rs = state[row.id] ?? EMPTY_ROW_STATE;
    if (rs.picking !== null) return;
    patchRow(row.id, { picking: idx, error: null });
    try {
      await api.pickApproval(selectedAvatar, row.id, idx, rs.remark.trim());
      // Optimistically drop the row from the visible list.
      setRows((cur) => cur.filter((r) => r.id !== row.id));
      setState((cur) => {
        const next = { ...cur };
        delete next[row.id];
        return next;
      });
    } catch (e) {
      patchRow(row.id, {
        picking: null,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  };

  const backfill = async (): Promise<void> => {
    if (selectedAvatar === null || backfilling) return;
    setBackfilling(true);
    setBackfillMsg(null);
    try {
      const r = await api.backfillApprovals(selectedAvatar);
      setBackfillMsg(
        r.eligible === 0
          ? `Scanned ${r.scanned} threads — nothing missing.`
          : `Scanned ${r.scanned} threads, queued ${r.eligible} for candidate generation. Rows will appear as claude finishes (10s poll).`,
      );
      reload();
    } catch (e) {
      setBackfillMsg(`Backfill failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBackfilling(false);
    }
  };

  const dismiss = async (row: ApprovalRow): Promise<void> => {
    if (selectedAvatar === null) return;
    if (!confirm(`Dismiss this reply to ${row.participant}? It won't be sent.`)) return;
    try {
      await api.dismissApproval(selectedAvatar, row.id);
      setRows((cur) => cur.filter((r) => r.id !== row.id));
    } catch (e) {
      patchRow(row.id, { error: e instanceof Error ? e.message : String(e) });
    }
  };

  if (selectedAvatar === null) return <div className="p-8">Pick a persona first.</div>;

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-8 py-5">
        <div className="max-w-3xl mx-auto flex items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-gray-900">Approvals</h1>
            <p className="text-sm text-gray-500 mt-1">
              Pending replies to inbound DMs — pick one of 5 candidates to send.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void backfill()}
              disabled={backfilling}
              className="text-xs text-gray-700 px-3 py-1.5 border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50"
              title="Scan inbox for unanswered threads and stage 5 candidates for any missing from the queue"
            >
              {backfilling ? "Scanning…" : "Backfill from inbox"}
            </button>
            <button
              onClick={reload}
              className="text-xs text-gray-600 px-3 py-1.5 border border-gray-300 rounded hover:bg-gray-50"
            >
              Refresh
            </button>
          </div>
        </div>
        {backfillMsg !== null && (
          <div className="max-w-3xl mx-auto mt-3 text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded px-3 py-2">
            {backfillMsg}
          </div>
        )}
      </header>

      <div className="max-w-3xl mx-auto px-8 py-6 space-y-3">
        {!loaded ? (
          <div className="text-sm text-gray-500 italic">loading…</div>
        ) : rows.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-lg p-8 text-center text-sm text-gray-500">
            Nothing pending. New inbound DMs will stage 5 candidates here when auto-reply is off.
          </div>
        ) : (
          rows.map((row) => {
            const rs = state[row.id] ?? EMPTY_ROW_STATE;
            return (
              <ApprovalRowCard
                key={row.id}
                row={row}
                rowState={rs}
                onToggleExpand={() => patchRow(row.id, { expanded: !rs.expanded })}
                onTogglePrompt={(i) =>
                  patchRow(row.id, {
                    showPromptFor: rs.showPromptFor === i ? null : i,
                  })
                }
                onRemarkChange={(r) => patchRow(row.id, { remark: r })}
                onPick={(i) => void pick(row, i)}
                onDismiss={() => void dismiss(row)}
              />
            );
          })
        )}
      </div>
    </div>
  );
}

interface ApprovalRowCardProps {
  row: ApprovalRow;
  rowState: RowState;
  onToggleExpand: () => void;
  onTogglePrompt: (idx: number) => void;
  onRemarkChange: (r: string) => void;
  onPick: (idx: number) => void;
  onDismiss: () => void;
}

function ApprovalRowCard({
  row,
  rowState,
  onToggleExpand,
  onTogglePrompt,
  onRemarkChange,
  onPick,
  onDismiss,
}: ApprovalRowCardProps): ReactElement {
  return (
    <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
      <button
        onClick={onToggleExpand}
        className="w-full text-left px-4 py-3 hover:bg-gray-50 flex items-start gap-3"
      >
        <span
          className={cn(
            "flex-shrink-0 text-gray-400 transition-transform text-xs mt-0.5",
            rowState.expanded && "rotate-90",
          )}
        >
          ▸
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <span className="text-sm font-medium text-gray-900 truncate">{row.participant}</span>
            <span className="text-[10px] uppercase tracking-wide text-gray-500">{row.platform}</span>
            <span className="ml-auto text-[11px] text-gray-400">{relativeTime(row.created_at)}</span>
          </div>
          <div className="text-xs text-gray-600 truncate">{row.inbound_excerpt}</div>
          {!rowState.expanded && (
            <div className="mt-1 text-[11px] text-gray-400">
              {row.candidates.length} candidate{row.candidates.length === 1 ? "" : "s"} ready · click to
              review
            </div>
          )}
        </div>
      </button>

      {rowState.expanded && (
        <div className="border-t border-gray-100 bg-gray-50 px-4 py-4 space-y-3">
          <textarea
            value={rowState.remark}
            onChange={(e) => onRemarkChange(e.target.value)}
            placeholder="Optional remark — why are you about to pick what you pick?"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm h-14 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {row.candidates.map((c, i) => (
              <CandidateCard
                key={i}
                candidate={c}
                showPrompt={rowState.showPromptFor === i}
                onTogglePrompt={() => onTogglePrompt(i)}
                onPick={() => onPick(i)}
                picking={rowState.picking === i}
                disabled={rowState.picking !== null && rowState.picking !== i}
                pickLabel="Send this"
              />
            ))}
          </div>
          {rowState.error !== null && (
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
              {rowState.error}
            </div>
          )}
          <div className="flex justify-end">
            <button onClick={onDismiss} className="text-xs text-gray-600 px-3 py-1 hover:text-red-700">
              Dismiss (don't send)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
