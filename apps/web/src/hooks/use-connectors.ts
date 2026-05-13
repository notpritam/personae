// apps/web/src/hooks/use-connectors.ts
// Loads per-avatar connector status, falling back to the extension status endpoint.

import { useEffect, useState } from "react";
import { api, type Connector, type Platform } from "../lib/api.js";

const META_PLATFORMS: Platform[] = ["instagram", "facebook", "whatsapp"];
const FUTURE_PLATFORMS: Platform[] = ["x", "tiktok", "youtube", "linkedin"];

export function useConnectors(avatarName: string | null): {
  connectors: Connector[];
  loaded: boolean;
} {
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (avatarName === null) {
      setConnectors([]);
      setLoaded(true);
      return;
    }
    setLoaded(false);
    api
      .getConnectors(avatarName)
      .then((list) => setConnectors(list))
      .catch(async () => {
        const ext = await fetch("/api/extension/status")
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        const metaConnected = ext !== null && ext.connected === true && ext.paired_avatar === avatarName;
        const list: Connector[] = [
          ...META_PLATFORMS.map((p) => ({
            platform: p,
            connected: metaConnected,
            via: "meta_business_suite_extension" as const,
          })),
          ...FUTURE_PLATFORMS.map((p) => ({ platform: p, connected: false })),
        ];
        setConnectors(list);
      })
      .finally(() => setLoaded(true));
  }, [avatarName]);

  return { connectors, loaded };
}
