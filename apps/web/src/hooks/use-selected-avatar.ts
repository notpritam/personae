// apps/web/src/hooks/use-selected-avatar.ts
// localStorage-backed active-persona selection. Default = most recently updated.

import { useCallback, useEffect, useState } from "react";
import type { AvatarSummary } from "../lib/api.js";

const STORAGE_KEY = "personae.selected_avatar";

function pickDefault(avatars: AvatarSummary[]): string | null {
  if (avatars.length === 0) return null;
  return [...avatars].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0]!.name;
}

export function useSelectedAvatar(avatars: AvatarSummary[]): {
  selected: string | null;
  setSelected: (name: string) => void;
} {
  const [selected, setSelectedState] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored !== null && avatars.some((a) => a.name === stored)) return stored;
    return pickDefault(avatars);
  });

  useEffect(() => {
    if (selected !== null && avatars.some((a) => a.name === selected)) return;
    setSelectedState(pickDefault(avatars));
  }, [avatars, selected]);

  const setSelected = useCallback((name: string): void => {
    setSelectedState(name);
    if (typeof window !== "undefined") localStorage.setItem(STORAGE_KEY, name);
  }, []);

  return { selected, setSelected };
}
