// apps/web/src/components/approval-card.tsx
// Single HIL approval row: shows the AI-proposed reply or scheduled post, lets
// the curator edit the text inline, then POSTs the decision to the backend.
// On success the parent removes this item from the list via `onResolved`.

import { useState, type ReactElement } from "react";
import type { Platform } from "../lib/api.js";
import { PlatformBadge } from "./platform-badge.js";

export type ApprovalKind = "dm_reply" | "scheduled_post";

export interface ApprovalItem {
  id: string;
  kind: ApprovalKind;
  platform: Platform;
  created_at: string;
  thread_id?: string;
  participant?: string;
  inbound_excerpt?: string;
  proposed_text: string;
  caption?: string;
  scheduled_for?: string | null;
}

export function ApprovalCard({
  avatarName,
  item,
  onResolved,
}: {
  avatarName: string;
  item: ApprovalItem;
  onResolved: (id: string) => void;
}): ReactElement {
  const [text, setText] = useState<string>(item.proposed_text);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const decide = async (decision: "approve" | "reject"): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/avatars/${encodeURIComponent(avatarName)}/approvals/${encodeURIComponent(item.id)}/decide`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            decision,
            edited_text: decision === "approve" ? text : undefined,
          }),
        },
      );
      if (!res.ok) {
        setError(`Request failed (${res.status})`);
        return;
      }
      onResolved(item.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="bg-white border border-gray-200 rounded-2xl p-5">
      <header className="flex items-center gap-2 mb-3">
        <PlatformBadge platform={item.platform} />
        <span className="text-xs text-gray-500 uppercase tracking-wide">
          {item.kind === "dm_reply" ? "DM REPLY" : "SCHEDULED POST"}
        </span>
        <span className="ml-auto text-xs text-gray-400">{item.created_at}</span>
      </header>

      {item.kind === "dm_reply" && (
        <div className="mb-3 text-sm">
          <div className="text-xs text-gray-500 mb-1">
            To <span className="font-medium">{item.participant ?? "(unknown)"}</span>, in reply to:
          </div>
          <blockquote className="bg-gray-50 border-l-2 border-gray-300 pl-3 py-1 text-gray-700">
            {item.inbound_excerpt ?? "(no excerpt)"}
          </blockquote>
        </div>
      )}

      {item.kind === "scheduled_post" && item.scheduled_for !== undefined && item.scheduled_for !== null && (
        <div className="mb-3 text-xs text-gray-500">
          Scheduled for <span className="font-medium text-gray-700">{item.scheduled_for}</span>
        </div>
      )}

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        disabled={busy}
        className="w-full border border-gray-200 rounded-lg p-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
      />

      {error !== null && <div className="text-xs text-red-600 mt-2">{error}</div>}

      <div className="flex gap-2 mt-3">
        <button
          type="button"
          onClick={() => {
            void decide("approve");
          }}
          disabled={busy}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 disabled:opacity-50"
        >
          Approve & send
        </button>
        <button
          type="button"
          onClick={() => {
            void decide("reject");
          }}
          disabled={busy}
          className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-sm hover:bg-gray-50 disabled:opacity-50"
        >
          Reject
        </button>
      </div>
    </article>
  );
}
