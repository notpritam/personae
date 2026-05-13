// apps/web/src/routes/home.tsx
// Home — Life dashboard. Top row puts the avatar's current state and identity
// side by side ("who they are right now"). Middle row pairs family, timeline,
// memory highlights, and the cross-platform to-do list. Bottom row keeps the
// outward/social shortcuts (quick actions + recent activity feed).

import type { ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { LifeStateHero } from "../components/life-state-hero.js";
import { IdentityCard } from "../components/identity-card.js";
import { FamilyPreview } from "../components/family-preview.js";
import { TimelinePreview } from "../components/timeline-preview.js";
import { MemoryHighlights } from "../components/memory-highlights.js";
import { TodoSection } from "../components/todo-section.js";
import { QuickActionsRow } from "../components/quick-actions-row.js";
import { RecentActivityFeed } from "../components/recent-activity-feed.js";
import { BusinessSuiteHomeCard } from "../components/business-suite-home-card.js";

export function Home(): ReactElement {
  const { selectedAvatar } = useAppShell();
  if (selectedAvatar === null) {
    return <div className="p-8 text-sm text-gray-500">No persona selected.</div>;
  }
  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6">
      <BusinessSuiteHomeCard avatarName={selectedAvatar} />
      <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
        <div className="md:col-span-3">
          <LifeStateHero avatarName={selectedAvatar} />
        </div>
        <div className="md:col-span-2">
          <IdentityCard avatarName={selectedAvatar} />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <FamilyPreview avatarName={selectedAvatar} />
        <TimelinePreview avatarName={selectedAvatar} />
        <MemoryHighlights avatarName={selectedAvatar} />
        <TodoSection avatarName={selectedAvatar} />
      </div>

      <QuickActionsRow />
      <RecentActivityFeed avatarName={selectedAvatar} />
    </div>
  );
}
