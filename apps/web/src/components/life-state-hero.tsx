// apps/web/src/components/life-state-hero.tsx
// Primary "Right now" card on the Life dashboard. Wraps <StatePanel> with a
// header/subtitle and the dashboard card chrome so the avatar's current
// mood / activity / location is the first thing the operator sees.

import type { ReactElement } from "react";
import { StatePanel } from "./state-panel.js";

interface LifeStateHeroProps {
  avatarName: string;
}

export function LifeStateHero({ avatarName }: LifeStateHeroProps): ReactElement {
  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-6">
      <header className="mb-4">
        <h2 className="text-lg font-semibold">Right now</h2>
        <p className="text-sm text-gray-500">What @{avatarName} is doing, where they are, how they feel.</p>
      </header>
      <StatePanel avatarName={avatarName} />
    </section>
  );
}
