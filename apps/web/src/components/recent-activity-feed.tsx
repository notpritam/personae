// apps/web/src/components/recent-activity-feed.tsx
// Cross-platform recent activity feed for Home. Fetches DM threads from each
// live connector, merges, sorts by last activity, and renders the top 5 rows.

import { useEffect, useState, type ReactElement } from "react";
import { useConnectors } from "../hooks/use-connectors.js";
import { PlatformBadge } from "./platform-badge.js";
import type { Platform } from "../lib/api.js";

interface ActivityRow {
  platform: Platform;
  thread_id: string;
  participant: string;
  snippet: string;
  last_activity_at: string | null;
}

function asActivityRow(value: unknown, platform: Platform): ActivityRow | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const threadId = typeof v.thread_id === "string" ? v.thread_id : null;
  const participant = typeof v.participant === "string" ? v.participant : null;
  const snippet = typeof v.snippet === "string" ? v.snippet : "";
  const lastActivityAt =
    typeof v.last_activity_at === "string" ? v.last_activity_at : v.last_activity_at === null ? null : null;
  if (threadId === null || participant === null) return null;
  return { platform, thread_id: threadId, participant, snippet, last_activity_at: lastActivityAt };
}

function formatTimestamp(iso: string | null): string {
  if (iso === null) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export function RecentActivityFeed({ avatarName }: { avatarName: string }): ReactElement {
  const { connectors } = useConnectors(avatarName);
  const [rows, setRows] = useState<ActivityRow[] | null>(null);

  const liveConnectors = connectors.filter((c) => c.connected);
  const livePlatformsKey = liveConnectors
    .map((c) => c.platform)
    .sort()
    .join(",");

  useEffect(() => {
    let cancelled = false;
    if (liveConnectors.length === 0) {
      setRows([]);
      return;
    }
    setRows(null);
    Promise.all(
      liveConnectors.map((c) =>
        fetch(`/api/avatars/${encodeURIComponent(avatarName)}/dm/${c.platform}/threads`)
          .then((r) => (r.ok ? r.json() : []))
          .then((list: unknown): ActivityRow[] => {
            if (!Array.isArray(list)) return [];
            const mapped: ActivityRow[] = [];
            for (const item of list) {
              const row = asActivityRow(item, c.platform);
              if (row !== null) mapped.push(row);
            }
            return mapped;
          })
          .catch((): ActivityRow[] => []),
      ),
    ).then((groups) => {
      if (cancelled) return;
      const merged = groups.flat();
      merged.sort((a, b) => (b.last_activity_at ?? "").localeCompare(a.last_activity_at ?? ""));
      setRows(merged.slice(0, 5));
    });
    return (): void => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatarName, livePlatformsKey]);

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-6">
      <h2 className="text-base font-semibold mb-1">Recent activity</h2>
      <p className="text-sm text-gray-600 mb-4">Latest DM threads across every connected platform.</p>
      {rows === null ? (
        <div className="text-sm text-gray-500 py-3">loading…</div>
      ) : rows.length === 0 ? (
        <div className="text-sm text-gray-500 py-3 border-t border-gray-100">No recent activity.</div>
      ) : (
        <ul>
          {rows.map((r) => (
            <li
              key={`${r.platform}:${r.thread_id}`}
              className="py-3 border-t border-gray-100 flex items-start gap-3"
            >
              <div className="shrink-0 mt-0.5">
                <PlatformBadge platform={r.platform} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate">{r.participant}</div>
                <div className="text-xs text-gray-600 truncate">{r.snippet}</div>
              </div>
              <div className="text-[11px] text-gray-400 shrink-0 whitespace-nowrap">
                {formatTimestamp(r.last_activity_at)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
