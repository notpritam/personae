// apps/web/src/components/platform-filter.tsx
// Multi-select platform toggle row built on PlatformBadge.

import type { ReactElement } from "react";
import type { Platform } from "../lib/api.js";
import { PlatformBadge } from "./platform-badge.js";

export function PlatformFilter({
  available,
  selected,
  onChange,
}: {
  available: Platform[];
  selected: Set<Platform>;
  onChange: (next: Set<Platform>) => void;
}): ReactElement {
  const toggle = (p: Platform): void => {
    const next = new Set(selected);
    if (next.has(p)) next.delete(p);
    else next.add(p);
    onChange(next);
  };
  return (
    <div className="flex flex-wrap gap-2">
      {available.map((p) => {
        const on = selected.has(p);
        return (
          <button
            key={p}
            type="button"
            onClick={() => toggle(p)}
            className={`rounded-full border px-2 py-0.5 transition ${
              on ? "border-blue-500 ring-1 ring-blue-500" : "border-transparent opacity-60 hover:opacity-100"
            }`}
          >
            <PlatformBadge platform={p} />
          </button>
        );
      })}
    </div>
  );
}
