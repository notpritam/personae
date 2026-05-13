// apps/web/src/components/home-header-card.tsx
// Persona header card for the Home route: avatar bubble, @name, tagline,
// timezone / locale, and a connector-summary chip.

import { useEffect, useState, type ReactElement } from "react";
import { api, type AvatarBundle } from "../lib/api.js";
import { useConnectors } from "../hooks/use-connectors.js";

export function HomeHeaderCard({ avatarName }: { avatarName: string }): ReactElement {
  const [bundle, setBundle] = useState<AvatarBundle | null>(null);
  const { connectors, loaded: connectorsLoaded } = useConnectors(avatarName);

  useEffect(() => {
    let cancelled = false;
    setBundle(null);
    api
      .getAvatar(avatarName)
      .then((b) => {
        if (!cancelled) setBundle(b);
      })
      .catch(() => {
        if (!cancelled) setBundle(null);
      });
    return (): void => {
      cancelled = true;
    };
  }, [avatarName]);

  const connectedCount = connectors.filter((c) => c.connected).length;
  const totalCount = connectors.length;
  const initial = avatarName[0]?.toUpperCase() ?? "?";
  const identity = bundle?.identity ?? null;

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-6 flex items-start gap-5">
      <div className="w-16 h-16 rounded-full bg-gradient-to-br from-purple-400 to-pink-400 flex items-center justify-center text-white text-2xl font-semibold shrink-0">
        {initial}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-semibold truncate">@{avatarName}</h1>
          {connectorsLoaded && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700">
              {connectedCount} of {totalCount} platforms connected
            </span>
          )}
        </div>
        {identity !== null && identity.tagline !== "" && (
          <p className="text-sm text-gray-700 mt-1">{identity.tagline}</p>
        )}
        {identity !== null && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-gray-500">
            <span>Timezone: {identity.timezone}</span>
            <span>Locale: {identity.locale}</span>
          </div>
        )}
      </div>
    </section>
  );
}
