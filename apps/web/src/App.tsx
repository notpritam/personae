// apps/web/src/App.tsx
// Top-level routes. Reads config to decide whether to redirect to onboarding.

import { useEffect, useState, type ReactElement } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { api, type PersonaeConfig } from "./lib/api.js";
import { Onboarding } from "./routes/onboarding.js";
import { Dashboard } from "./routes/dashboard.js";
import { AvatarWizard } from "./routes/avatar-wizard.js";
import { AvatarDetail } from "./routes/avatar-detail.js";

export function App(): ReactElement {
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  const location = useLocation();

  useEffect(() => {
    api.getConfig().then((cfg: PersonaeConfig) => {
      setOnboarded(cfg.api_keys.elevenlabs != null && cfg.api_keys.replicate != null);
    });
  }, []);

  if (onboarded === null) return <div className="p-8">loading…</div>;
  if (!onboarded && location.pathname !== "/onboarding") return <Navigate to="/onboarding" replace />;

  return (
    <Routes>
      <Route path="/onboarding" element={<Onboarding onDone={() => setOnboarded(true)} />} />
      <Route path="/" element={<Dashboard />} />
      <Route path="/avatars/new" element={<AvatarWizard />} />
      <Route path="/avatars/:name" element={<AvatarDetail />} />
    </Routes>
  );
}
