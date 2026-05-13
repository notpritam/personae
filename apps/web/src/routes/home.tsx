// apps/web/src/routes/home.tsx
// Home — cross-platform persona overview. Composes the header card, quick
// actions row, to-do list, and recent activity feed for the selected avatar.

import type { ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { HomeHeaderCard } from "../components/home-header-card.js";
import { QuickActionsRow } from "../components/quick-actions-row.js";
import { TodoSection } from "../components/todo-section.js";
import { RecentActivityFeed } from "../components/recent-activity-feed.js";

export function Home(): ReactElement {
  const { selectedAvatar } = useAppShell();
  if (selectedAvatar === null) {
    return <div className="p-8 text-sm text-gray-500">No persona selected.</div>;
  }
  return (
    <div className="p-8 max-w-6xl mx-auto space-y-6">
      <HomeHeaderCard avatarName={selectedAvatar} />
      <QuickActionsRow />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <TodoSection avatarName={selectedAvatar} />
        </div>
        <div>
          <RecentActivityFeed avatarName={selectedAvatar} />
        </div>
      </div>
    </div>
  );
}
