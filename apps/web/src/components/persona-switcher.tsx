// apps/web/src/components/persona-switcher.tsx
// Avatar dropdown anchored in the sidebar header. Lists every persona and
// offers a "+ Create new persona" footer that routes to the wizard.

import { useState, type ReactElement } from "react";
import { useNavigate } from "react-router-dom";
import type { AvatarSummary } from "../lib/api.js";

export function PersonaSwitcher({
  avatars,
  selected,
  onSelect,
}: {
  avatars: AvatarSummary[];
  selected: string | null;
  onSelect: (name: string) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const current = avatars.find((a) => a.name === selected);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-gray-50 transition"
      >
        <div className="w-7 h-7 rounded-full bg-gradient-to-br from-purple-400 to-pink-400 flex items-center justify-center text-white text-xs font-semibold">
          {current !== undefined ? (current.name[0]?.toUpperCase() ?? "?") : "?"}
        </div>
        <div className="flex-1 text-left truncate text-sm font-medium">
          {current !== undefined ? `@${current.name}` : "No persona"}
        </div>
        <svg className="w-4 h-4 text-gray-500" viewBox="0 0 20 20" fill="currentColor">
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.06l3.71-3.83a.75.75 0 111.08 1.04l-4.25 4.39a.75.75 0 01-1.08 0L5.21 8.27a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg overflow-hidden z-10">
          {avatars.map((a) => (
            <button
              key={a.name}
              type="button"
              onClick={() => {
                onSelect(a.name);
                setOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50"
            >
              <div className="w-6 h-6 rounded-full bg-gradient-to-br from-purple-400 to-pink-400 flex items-center justify-center text-white text-[10px] font-semibold">
                {a.name[0]?.toUpperCase() ?? "?"}
              </div>
              <span className="truncate">@{a.name}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              navigate("/avatars/new");
            }}
            className="w-full px-3 py-2 text-left text-sm text-blue-600 hover:bg-blue-50 border-t border-gray-100"
          >
            + Create new persona
          </button>
        </div>
      )}
    </div>
  );
}
