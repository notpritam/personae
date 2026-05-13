// apps/web/src/routes/timeline.tsx
// Top-level Timeline page — wraps the existing TimelineSection component for
// the selected avatar. Part of the Phase 7.5 Life IA reorg (Timeline pulled out
// of Content tabs into its own first-class route).

import type { ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { TimelineSection } from "../components/timeline-section.js";

export function Timeline(): ReactElement {
  const { selectedAvatar } = useAppShell();
  if (selectedAvatar === null) {
    return <div className="p-8">Pick a persona first.</div>;
  }
  return (
    <div className="p-8 max-w-5xl mx-auto">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold">Timeline</h1>
        <p className="text-sm text-gray-600">
          Life events for @{selectedAvatar} — the chronological record of what your persona has done.
        </p>
      </header>
      <TimelineSection avatarName={selectedAvatar} />
    </div>
  );
}
