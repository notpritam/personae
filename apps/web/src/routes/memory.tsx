// apps/web/src/routes/memory.tsx
// Top-level Memory page — wraps the existing MemorySection component for
// the selected avatar. Part of the Phase 7.5 Life IA reorg (Memory pulled out
// of Content tabs into its own first-class route).

import type { ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { MemorySection } from "../components/memory-section.js";

export function Memory(): ReactElement {
  const { selectedAvatar } = useAppShell();
  if (selectedAvatar === null) {
    return <div className="p-8">Pick a persona first.</div>;
  }
  return (
    <div className="p-8 max-w-5xl mx-auto">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold">Memory</h1>
        <p className="text-sm text-gray-600">
          Character memory for @{selectedAvatar} — personality, preferences, skills, and backstory beats.
        </p>
      </header>
      <MemorySection avatarName={selectedAvatar} />
    </div>
  );
}
