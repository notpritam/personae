// apps/web/src/components/memory-highlights.tsx
// Compact "Memory highlights" preview on the Life dashboard. Excludes
// relationships (those live in <FamilyPreview>) and shows the five most
// recently updated memory entries.

import { useEffect, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import type { MemoryEntry } from "@personae/types";
import { api } from "../lib/api.js";

interface MemoryHighlightsProps {
  avatarName: string;
}

const MAX_PREVIEW = 5;

export function MemoryHighlights({ avatarName }: MemoryHighlightsProps): ReactElement {
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .listMemory(avatarName)
      .then((list) => {
        if (cancelled) return;
        setEntries(list);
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

  const filtered = entries.filter((e) => e.category !== "relationships");
  const sorted = [...filtered].sort((a, b) =>
    a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0,
  );
  const preview = sorted.slice(0, MAX_PREVIEW);

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-6 h-full flex flex-col">
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Memory highlights</h2>
        <Link to="/memory" className="text-xs text-blue-600 hover:underline shrink-0">
          View all →
        </Link>
      </header>

      {error !== null && (
        <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">{error}</div>
      )}

      {loading && <p className="text-sm text-gray-500">loading…</p>}

      {!loading && preview.length === 0 && (
        <p className="text-sm text-gray-500">
          No memory entries yet.{" "}
          <Link to="/memory" className="text-blue-600 hover:underline">
            Add one →
          </Link>
        </p>
      )}

      {!loading && preview.length > 0 && (
        <ul className="space-y-2">
          {preview.map((entry) => (
            <li key={entry.id} className="flex items-start gap-2">
              <span className="text-[10px] uppercase tracking-wide font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 shrink-0 mt-0.5">
                {entry.category}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-gray-900 truncate">{entry.key}</p>
                <p className="text-xs text-gray-600 line-clamp-1">{entry.value}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
