// apps/web/src/components/family-preview.tsx
// Compact "Family & relationships" preview on the Life dashboard. Shows up to
// four MemoryEntry rows where category === "relationships"; full CRUD lives
// on the /family route.

import { useEffect, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import type { MemoryEntry } from "@personae/types";
import { api } from "../lib/api.js";

interface FamilyPreviewProps {
  avatarName: string;
}

const MAX_PREVIEW = 4;

export function FamilyPreview({ avatarName }: FamilyPreviewProps): ReactElement {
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

  const family = entries.filter((e) => e.category === "relationships");
  const preview = family.slice(0, MAX_PREVIEW);

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-6 h-full flex flex-col">
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Family &amp; relationships</h2>
        <Link to="/family" className="text-xs text-blue-600 hover:underline shrink-0">
          View all →
        </Link>
      </header>

      {error !== null && (
        <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">{error}</div>
      )}

      {loading && <p className="text-sm text-gray-500">loading…</p>}

      {!loading && family.length === 0 && (
        <p className="text-sm text-gray-500">
          No family members yet.{" "}
          <Link to="/family" className="text-blue-600 hover:underline">
            Add one →
          </Link>
        </p>
      )}

      {!loading && preview.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {preview.map((entry) => (
            <article
              key={entry.id}
              className="p-3 border border-gray-200 rounded-lg bg-gray-50 flex flex-col gap-1"
            >
              <h3 className="font-semibold text-sm text-gray-900 truncate">{entry.key}</h3>
              <p className="text-xs text-gray-700 line-clamp-2">{entry.value}</p>
              {entry.context !== undefined && entry.context.length > 0 && (
                <p className="text-xs italic text-gray-500 line-clamp-1">{entry.context}</p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
