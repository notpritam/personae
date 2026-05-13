// apps/web/src/routes/approvals.tsx
// HIL approvals queue. Lists pending DM replies and scheduled posts waiting for
// curator review when auto-send is off. Backend endpoint is a Phase 8 stub —
// 404 surfaces an amber banner but the UI contract is locked in here.

import { useEffect, useState, type ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { ApprovalCard, type ApprovalItem } from "../components/approval-card.js";

function asApprovalItem(value: unknown): ApprovalItem | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string") return null;
  if (v.kind !== "dm_reply" && v.kind !== "scheduled_post") return null;
  if (typeof v.platform !== "string") return null;
  if (typeof v.created_at !== "string") return null;
  if (typeof v.proposed_text !== "string") return null;
  const item: ApprovalItem = {
    id: v.id,
    kind: v.kind,
    platform: v.platform as ApprovalItem["platform"],
    created_at: v.created_at,
    proposed_text: v.proposed_text,
  };
  if (typeof v.thread_id === "string") item.thread_id = v.thread_id;
  if (typeof v.participant === "string") item.participant = v.participant;
  if (typeof v.inbound_excerpt === "string") item.inbound_excerpt = v.inbound_excerpt;
  if (typeof v.caption === "string") item.caption = v.caption;
  if (typeof v.scheduled_for === "string" || v.scheduled_for === null) {
    item.scheduled_for = v.scheduled_for;
  }
  return item;
}

export function Approvals(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const [items, setItems] = useState<ApprovalItem[] | null>(null);
  const [backendReady, setBackendReady] = useState<boolean>(true);

  useEffect(() => {
    if (selectedAvatar === null) {
      setItems(null);
      return;
    }
    let cancelled = false;
    setItems(null);
    fetch(`/api/avatars/${encodeURIComponent(selectedAvatar)}/approvals`)
      .then(async (r) => {
        if (cancelled) return;
        if (r.status === 404) {
          setBackendReady(false);
          setItems([]);
          return;
        }
        setBackendReady(true);
        if (!r.ok) {
          setItems([]);
          return;
        }
        const raw: unknown = await r.json();
        if (cancelled) return;
        if (!Array.isArray(raw)) {
          setItems([]);
          return;
        }
        const mapped: ApprovalItem[] = [];
        for (const entry of raw) {
          const parsed = asApprovalItem(entry);
          if (parsed !== null) mapped.push(parsed);
        }
        setItems(mapped);
      })
      .catch(() => {
        if (cancelled) return;
        setItems([]);
      });
    return (): void => {
      cancelled = true;
    };
  }, [selectedAvatar]);

  if (selectedAvatar === null) return <div className="p-8">Pick a persona first.</div>;

  return (
    <div className="p-8 max-w-3xl mx-auto">
      <h1 className="text-2xl font-semibold mb-1">Approvals</h1>
      <p className="text-sm text-gray-600 mb-6">
        When auto-send is off, AI-proposed replies and scheduled posts queue here for your review.
      </p>
      {!backendReady && (
        <div className="mb-4 text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-3">
          Backend approval queue ships in Phase 8. The UI is ready and will populate once endpoints are live.
        </div>
      )}
      {items === null ? (
        <div className="text-sm text-gray-500">loading…</div>
      ) : items.length === 0 ? (
        <div className="text-sm text-gray-500">Nothing pending.</div>
      ) : (
        <div className="space-y-4">
          {items.map((i) => (
            <ApprovalCard
              key={i.id}
              avatarName={selectedAvatar}
              item={i}
              onResolved={(id) => setItems((cur) => (cur ?? []).filter((x) => x.id !== id))}
            />
          ))}
        </div>
      )}
    </div>
  );
}
