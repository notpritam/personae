// apps/web/src/components/timeline-preview.tsx
// Compact "Recent timeline" preview on the Life dashboard. Shows the five
// most recent events (descending by date); full CRUD lives on /timeline.

import { useEffect, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import type { Event as TimelineEvent } from "@personae/types";
import { api } from "../lib/api.js";

interface TimelinePreviewProps {
  avatarName: string;
}

const MAX_PREVIEW = 5;

function formatDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function TimelinePreview({ avatarName }: TimelinePreviewProps): ReactElement {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .listEvents(avatarName)
      .then((list) => {
        if (cancelled) return;
        setEvents(list);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return (): void => {
      cancelled = true;
    };
  }, [avatarName]);

  const sorted = [...events].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const preview = sorted.slice(0, MAX_PREVIEW);

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-6 h-full flex flex-col">
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Recent timeline</h2>
        <Link to="/timeline" className="text-xs text-blue-600 hover:underline shrink-0">
          View all →
        </Link>
      </header>

      {error !== null && (
        <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">{error}</div>
      )}

      {loading && <p className="text-sm text-gray-500">loading…</p>}

      {!loading && preview.length === 0 && (
        <p className="text-sm text-gray-500">
          No timeline events yet.{" "}
          <Link to="/timeline" className="text-blue-600 hover:underline">
            Add one →
          </Link>
        </p>
      )}

      {!loading && preview.length > 0 && (
        <ul className="space-y-3">
          {preview.map((event) => (
            <li key={event.id} className="flex gap-3 items-start">
              <span className="text-xs text-gray-500 w-24 shrink-0 pt-0.5">{formatDate(event.date)}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-gray-900 truncate">{event.title}</p>
                {event.description !== "" && (
                  <p className="text-xs text-gray-500 line-clamp-1">{event.description}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
