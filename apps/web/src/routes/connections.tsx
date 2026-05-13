// apps/web/src/routes/connections.tsx
// Connections page — grid of per-platform tiles showing which connectors are
// wired to the active persona. Meta platforms get a "Pair extension" CTA that
// deep-links to /onboarding; future platforms render in an "Available soon"
// state via ConnectionCard.

import { type ReactElement } from "react";
import { useNavigate } from "react-router-dom";
import { useAppShell } from "../components/app-shell.js";
import { ConnectionCard } from "../components/connection-card.js";
import { useConnectors } from "../hooks/use-connectors.js";

export function Connections(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const { connectors, loaded } = useConnectors(selectedAvatar);
  const navigate = useNavigate();

  if (selectedAvatar === null) return <div className="p-8">Pick a persona first.</div>;
  if (!loaded) return <div className="p-8">loading…</div>;

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <h1 className="text-2xl font-semibold mb-1">Connections</h1>
      <p className="text-sm text-gray-600 mb-6">
        Wire @{selectedAvatar} up to the platforms it should curate.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {connectors.map((c) => (
          <ConnectionCard key={c.platform} connector={c} onPair={() => navigate("/onboarding")} />
        ))}
      </div>
    </div>
  );
}
