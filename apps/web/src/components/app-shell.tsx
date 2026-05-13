// apps/web/src/components/app-shell.tsx
// Authenticated layout shell: loads the avatar list once, owns the global
// selected-persona state, and renders the sidebar plus the routed outlet.
// Child routes pull state via `useAppShell()` (typed Outlet context).

import { useEffect, useState, type ReactElement } from "react";
import { Outlet, useOutletContext } from "react-router-dom";
import { api, type AvatarSummary } from "../lib/api.js";
import { useSelectedAvatar } from "../hooks/use-selected-avatar.js";
import { Sidebar } from "./sidebar.js";

export interface AppShellContext {
  selectedAvatar: string | null;
  avatars: AvatarSummary[];
  reloadAvatars: () => Promise<void>;
}

export function AppShell(): ReactElement {
  const [avatars, setAvatars] = useState<AvatarSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const { selected, setSelected } = useSelectedAvatar(avatars);

  const reloadAvatars = async (): Promise<void> => {
    const list = await api.listAvatars();
    setAvatars(list);
  };

  useEffect(() => {
    reloadAvatars()
      .catch(() => setAvatars([]))
      .finally(() => setLoaded(true));
  }, []);

  if (!loaded) return <div className="p-8">loading…</div>;

  const context: AppShellContext = {
    selectedAvatar: selected,
    avatars,
    reloadAvatars,
  };

  return (
    <div className="flex min-h-screen bg-gray-50">
      <Sidebar avatars={avatars} selected={selected} onSelect={setSelected} />
      <main className="flex-1 min-w-0">
        <Outlet context={context} />
      </main>
    </div>
  );
}

export function useAppShell(): AppShellContext {
  return useOutletContext<AppShellContext>();
}
