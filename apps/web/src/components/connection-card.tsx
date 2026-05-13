// apps/web/src/components/connection-card.tsx
// Single platform tile rendered on the Connections page. Shows connection
// state for one Connector and (for Meta platforms) a "Pair extension" CTA
// when the connector is not yet wired up to this persona.

import type { ReactElement } from "react";
import type { Connector, Platform } from "../lib/api.js";
import { PlatformBadge } from "./platform-badge.js";

function isMetaPlatform(p: Platform): boolean {
  return p === "instagram" || p === "facebook" || p === "whatsapp";
}

export function ConnectionCard({
  connector,
  onPair,
}: {
  connector: Connector;
  onPair?: () => void;
}): ReactElement {
  const isMeta = isMetaPlatform(connector.platform);

  return (
    <article className="bg-white border border-gray-200 rounded-2xl p-5">
      <div className="flex items-center gap-2 mb-3">
        <PlatformBadge platform={connector.platform} />
      </div>
      <div className="text-sm mb-3">
        {connector.connected ? (
          <span className="text-green-700">
            Connected
            {connector.via === "meta_business_suite_extension" ? " via Business Suite extension" : ""}
          </span>
        ) : isMeta ? (
          <span className="text-gray-600">Not paired with this persona.</span>
        ) : (
          <span className="text-gray-500">Available soon.</span>
        )}
      </div>
      {isMeta && !connector.connected && onPair !== undefined && (
        <button
          type="button"
          onClick={onPair}
          className="px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg"
        >
          Pair extension
        </button>
      )}
    </article>
  );
}
