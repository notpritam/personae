// apps/web/src/App.tsx
// Top-level routes. Onboarding is optional — accessible at /onboarding but never forced.

import { type ReactElement } from "react";
import { Route, Routes } from "react-router-dom";
import { Onboarding } from "./routes/onboarding.js";
import { Dashboard } from "./routes/dashboard.js";
import { AvatarWizard } from "./routes/avatar-wizard.js";
import { AvatarDetail } from "./routes/avatar-detail.js";

export function App(): ReactElement {
  return (
    <Routes>
      <Route path="/onboarding" element={<Onboarding />} />
      <Route path="/" element={<Dashboard />} />
      <Route path="/avatars/new" element={<AvatarWizard />} />
      <Route path="/avatars/:name" element={<AvatarDetail />} />
    </Routes>
  );
}
