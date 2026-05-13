// apps/web/src/components/identity-card.tsx
// Identity card on the Life dashboard. Replaces the old HomeHeaderCard:
// avatar gradient bubble, @name, tagline, connector-summary chip, and a
// definition list of timezone / locale / created / updated.

import { useEffect, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { api, type AvatarBundle } from "../lib/api.js";
import { useConnectors } from "../hooks/use-connectors.js";

interface IdentityCardProps {
  avatarName: string;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function IdentityCard({ avatarName }: IdentityCardProps): ReactElement {
  const [bundle, setBundle] = useState<AvatarBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { connectors, loaded: connectorsLoaded } = useConnectors(avatarName);

  useEffect(() => {
    let cancelled = false;
    setBundle(null);
    setError(null);
    api
      .getAvatar(avatarName)
      .then((b) => {
        if (!cancelled) setBundle(b);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return (): void => {
      cancelled = true;
    };
  }, [avatarName]);

  const initial = avatarName[0]?.toUpperCase() ?? "?";
  const identity = bundle?.identity ?? null;
  const connectedCount = connectors.filter((c) => c.connected).length;
  const totalCount = connectors.length;

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-6 h-full flex flex-col">
      <div className="flex items-start gap-4">
        <div className="w-16 h-16 rounded-full bg-gradient-to-br from-purple-400 to-pink-400 flex items-center justify-center text-white text-2xl font-semibold shrink-0">
          {initial}
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-xl font-semibold truncate">@{avatarName}</h2>
          {identity !== null && identity.tagline !== "" && (
            <p className="text-sm text-gray-600 mt-1">{identity.tagline}</p>
          )}
          {connectorsLoaded && totalCount > 0 && (
            <span className="inline-flex items-center mt-2 px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700">
              {connectedCount} of {totalCount} platforms connected
            </span>
          )}
        </div>
      </div>

      {error !== null && identity === null && (
        <div className="mt-4 p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">{error}</div>
      )}

      {identity !== null && (
        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <div>
            <dt className="text-xs uppercase tracking-wide text-gray-500">Timezone</dt>
            <dd className="text-gray-900 mt-0.5 truncate">{identity.timezone}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-gray-500">Locale</dt>
            <dd className="text-gray-900 mt-0.5 truncate">{identity.locale}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-gray-500">Created</dt>
            <dd className="text-gray-900 mt-0.5">{formatDate(identity.created_at)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-gray-500">Updated</dt>
            <dd className="text-gray-900 mt-0.5">{formatDate(identity.updated_at)}</dd>
          </div>
        </dl>
      )}

      <div className="mt-auto pt-4">
        <Link to="/content?tab=files" className="text-xs text-blue-600 hover:underline">
          Edit raw files →
        </Link>
      </div>
    </section>
  );
}
