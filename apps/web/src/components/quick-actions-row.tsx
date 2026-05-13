// apps/web/src/components/quick-actions-row.tsx
// Row of four primary actions on Home. Only "Create Post" is live for Phase 7;
// the others render disabled with a "Coming soon" tooltip.

import type { ReactElement } from "react";
import { useNavigate } from "react-router-dom";

interface Action {
  key: string;
  label: string;
  description: string;
  live: boolean;
  to?: string;
}

const ACTIONS: Action[] = [
  {
    key: "post",
    label: "Create Post",
    description: "Compose a cross-platform post",
    live: true,
    to: "/content?tab=posts",
  },
  { key: "reel", label: "Create Reel", description: "Short-form video", live: false },
  { key: "ad", label: "Create Ad", description: "Paid promotion", live: false },
  { key: "story", label: "Create Story", description: "Ephemeral story post", live: false },
];

export function QuickActionsRow(): ReactElement {
  const navigate = useNavigate();
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {ACTIONS.map((a) => {
        const base = "text-left bg-white rounded-2xl border border-gray-200 p-4 transition-colors";
        if (!a.live) {
          return (
            <button
              key={a.key}
              type="button"
              disabled
              title="Coming soon"
              className={`${base} opacity-60 cursor-not-allowed`}
            >
              <div className="text-sm font-semibold text-gray-900">{a.label}</div>
              <div className="text-xs text-gray-500 mt-1">{a.description}</div>
            </button>
          );
        }
        return (
          <button
            key={a.key}
            type="button"
            onClick={(): void => {
              if (a.to !== undefined) navigate(a.to);
            }}
            className={`${base} hover:border-blue-500 hover:bg-blue-50`}
          >
            <div className="text-sm font-semibold text-gray-900">{a.label}</div>
            <div className="text-xs text-gray-500 mt-1">{a.description}</div>
          </button>
        );
      })}
    </div>
  );
}
