// apps/web/src/routes/settings.tsx
// Settings — browser extension status + raw config preferences (read-only for now).

import { useEffect, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { api, type PersonaeConfig } from "../lib/api.js";

interface ExtensionStatus {
  connected: boolean;
  paired_avatar: string | null;
}

export function Settings(): ReactElement {
  const [config, setConfig] = useState<PersonaeConfig | null>(null);
  const [extStatus, setExtStatus] = useState<ExtensionStatus | null>(null);

  useEffect(() => {
    api
      .getConfig()
      .then(setConfig)
      .catch(() => setConfig(null));
    fetch("/api/extension/status")
      .then((r) => (r.ok ? (r.json() as Promise<ExtensionStatus>) : null))
      .then(setExtStatus)
      .catch(() => setExtStatus(null));
  }, []);

  return (
    <div className="p-8 max-w-3xl mx-auto space-y-6">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <section className="bg-white border border-gray-200 rounded-2xl p-6">
        <h2 className="font-semibold mb-3">Browser extension</h2>
        {extStatus === null ? (
          <div className="text-sm text-gray-500">loading…</div>
        ) : (
          <div className="text-sm">
            <div>
              Connected: <span className="font-medium">{extStatus.connected ? "yes" : "no"}</span>
            </div>
            <div>
              Paired avatar:{" "}
              <span className="font-medium">
                {extStatus.paired_avatar !== null ? `@${extStatus.paired_avatar}` : "—"}
              </span>
            </div>
          </div>
        )}
        <Link to="/onboarding" className="inline-block mt-3 text-sm text-blue-600 hover:underline">
          Pair / re-pair extension →
        </Link>
      </section>

      <section className="bg-white border border-gray-200 rounded-2xl p-6">
        <h2 className="font-semibold mb-3">Preferences</h2>
        {config === null ? (
          <div className="text-sm text-gray-500">loading…</div>
        ) : (
          <pre className="text-xs bg-gray-50 border border-gray-200 rounded-lg p-3 overflow-auto">
            {JSON.stringify(config, null, 2)}
          </pre>
        )}
      </section>
    </div>
  );
}
