// apps/web/src/components/sidebar.tsx
// Fixed-width left rail with persona switcher, live nav grouped by section
// (Life / Output / Comms / Platforms), disabled stubs, and a Settings link
// pinned to the bottom. Approvals badge polls the per-avatar approvals queue
// (treats 404/empty as 0).

import { useEffect, useState, type ReactElement, type ReactNode } from "react";
import type { AvatarSummary } from "../lib/api.js";
import { cn } from "../lib/cn.js";
import { PersonaSwitcher } from "./persona-switcher.js";
import { SidebarNavItem } from "./sidebar-nav-item.js";

const COLLAPSED_KEY = "personae.sidebar.collapsed";

export function Sidebar({
  avatars,
  selected,
  onSelect,
}: {
  avatars: AvatarSummary[];
  selected: string | null;
  onSelect: (name: string) => void;
}): ReactElement {
  const [pendingCount, setPendingCount] = useState<number>(0);
  // Persist collapsed state across reloads. Lazy initialiser so we only
  // touch localStorage once on mount.
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (selected === null) {
      setPendingCount(0);
      return;
    }
    fetch(`/api/avatars/${encodeURIComponent(selected)}/approvals`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list: unknown) => setPendingCount(Array.isArray(list) ? list.length : 0))
      .catch(() => setPendingCount(0));
  }, [selected]);

  const toggle = (): void => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // ignore storage write failures
      }
      return next;
    });
  };

  const currentAvatar = avatars.find((a) => a.name === selected);

  return (
    <aside
      className={cn(
        "bg-white border-r border-gray-200 flex flex-col h-screen sticky top-0 transition-[width] duration-150",
        collapsed ? "w-14" : "w-60",
      )}
    >
      <div className="p-3 border-b border-gray-100">
        <div className={cn("flex items-center mb-1", collapsed ? "justify-center" : "justify-between px-3")}>
          {!collapsed && <span className="py-2 text-sm font-semibold text-gray-900">Personae</span>}
          <button
            type="button"
            onClick={toggle}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-700"
          >
            <ChevronIcon direction={collapsed ? "right" : "left"} />
          </button>
        </div>
        {collapsed ? (
          <button
            type="button"
            onClick={toggle}
            title={currentAvatar?.name ?? "Pick a persona"}
            className="w-9 h-9 rounded-full bg-gradient-to-br from-purple-400 to-pink-400 flex items-center justify-center text-white text-sm font-semibold mx-auto hover:opacity-90"
          >
            {currentAvatar !== undefined ? (currentAvatar.name[0]?.toUpperCase() ?? "?") : "?"}
          </button>
        ) : (
          <PersonaSwitcher avatars={avatars} selected={selected} onSelect={onSelect} />
        )}
      </div>
      <nav className={cn("flex-1 py-3 overflow-y-auto", collapsed ? "px-1 space-y-2" : "px-2 space-y-1")}>
        <SectionLabel collapsed={collapsed}>Life</SectionLabel>
        <SidebarNavItem to="/" icon={<HomeIcon />} label="Home" collapsed={collapsed} />
        <SidebarNavItem to="/timeline" icon={<TimelineIcon />} label="Timeline" collapsed={collapsed} />
        <SidebarNavItem to="/memory" icon={<MemoryIcon />} label="Memory" collapsed={collapsed} />
        <SidebarNavItem to="/family" icon={<FamilyIcon />} label="Family" collapsed={collapsed} />

        <SectionLabel collapsed={collapsed}>Output</SectionLabel>
        <SidebarNavItem to="/content" icon={<GridIcon />} label="Content" collapsed={collapsed} />
        <SidebarNavItem to="/playground" icon={<PlaygroundIcon />} label="Playground" collapsed={collapsed} />
        <SidebarNavItem to="/rules" icon={<RulesIcon />} label="Rules" collapsed={collapsed} />

        <SectionLabel collapsed={collapsed}>Comms</SectionLabel>
        <SidebarNavItem to="/inbox" icon={<InboxIcon />} label="Inbox" collapsed={collapsed} />
        <SidebarNavItem to="/posts" icon={<PostsIcon />} label="Posts" collapsed={collapsed} />
        <SidebarNavItem to="/comments" icon={<CommentsIcon />} label="Comments" collapsed={collapsed} />
        <SidebarNavItem
          to="/approvals"
          icon={<CheckIcon />}
          label="Approvals"
          collapsed={collapsed}
          badge={
            pendingCount > 0 ? (
              <span className="text-[10px] font-semibold bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full">
                {pendingCount}
              </span>
            ) : undefined
          }
        />

        <SectionLabel collapsed={collapsed}>Platforms</SectionLabel>
        <SidebarNavItem to="/connections" icon={<PlugIcon />} label="Connections" collapsed={collapsed} />

        <div className="my-2 border-t border-gray-100" />
        <SidebarNavItem
          to="/notifications"
          icon={<BellIcon />}
          label="Notifications"
          disabled
          collapsed={collapsed}
        />
        <SidebarNavItem to="/insights" icon={<ChartIcon />} label="Insights" disabled collapsed={collapsed} />
      </nav>
      <div className={cn("py-3 border-t border-gray-100 space-y-1", collapsed ? "px-1" : "px-2")}>
        <SidebarNavItem to="/settings" icon={<GearIcon />} label="Settings" collapsed={collapsed} />
      </div>
    </aside>
  );
}

function SectionLabel({ children, collapsed }: { children: ReactNode; collapsed: boolean }): ReactElement {
  if (collapsed) {
    // Replace the text label with a thin horizontal divider so the visual
    // grouping survives without the heading taking space.
    return <div className="mx-2 my-2 border-t border-gray-100" aria-hidden />;
  }
  return (
    <div className="text-xs font-medium text-gray-400 uppercase tracking-wide px-3 pt-3 pb-1">{children}</div>
  );
}

function ChevronIcon({ direction }: { direction: "left" | "right" }): ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="w-4 h-4"
    >
      {direction === "left" ? <path d="M15 6l-6 6 6 6" /> : <path d="M9 6l6 6-6 6" />}
    </svg>
  );
}

// --- Inline outline icons (Heroicons-style, hand-rolled to avoid new deps). ---

const SVG_PROPS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className: "w-5 h-5",
};

function HomeIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <path d="M3 11.5 12 4l9 7.5" />
      <path d="M5 10.5V20h14v-9.5" />
      <path d="M10 20v-5h4v5" />
    </svg>
  );
}

function InboxIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <path d="M4 13V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7" />
      <path d="M4 13h4l2 3h4l2-3h4v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5Z" />
    </svg>
  );
}

function CheckIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <path d="M5 12.5 10 17 19 7" />
    </svg>
  );
}

function GridIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </svg>
  );
}

function PlugIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <path d="M9 3v4" />
      <path d="M15 3v4" />
      <path d="M7 7h10v4a5 5 0 0 1-10 0V7Z" />
      <path d="M12 16v5" />
    </svg>
  );
}

function BellIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15L6 17Z" />
      <path d="M10 20a2 2 0 0 0 4 0" />
    </svg>
  );
}

function ChartIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <path d="M4 20V4" />
      <path d="M4 20h16" />
      <path d="M8 17v-5" />
      <path d="M12 17V9" />
      <path d="M16 17v-3" />
    </svg>
  );
}

function GearIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19 12c0 .6-.06 1.2-.18 1.75l2 1.55-2 3.46-2.36-.94a7 7 0 0 1-3 1.74L13 22h-4l-.46-2.44a7 7 0 0 1-3-1.74l-2.36.94-2-3.46 2-1.55A7.6 7.6 0 0 1 3 12c0-.6.06-1.2.18-1.75l-2-1.55 2-3.46 2.36.94a7 7 0 0 1 3-1.74L9 2h4l.46 2.44a7 7 0 0 1 3 1.74l2.36-.94 2 3.46-2 1.55c.12.55.18 1.15.18 1.75Z" />
    </svg>
  );
}

function TimelineIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function MemoryIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <path d="M6 4h10a2 2 0 0 1 2 2v14H8a2 2 0 0 1-2-2V4Z" />
      <path d="M6 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2" />
      <path d="M9 8h6" />
      <path d="M9 12h6" />
    </svg>
  );
}

function CommentsIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <path d="M21 12c0 4.418-4.03 8-9 8-1.21 0-2.36-.21-3.41-.6L3 21l1.8-4.59C3.66 15.15 3 13.64 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
      <path d="M8 11h8" />
      <path d="M8 14h5" />
    </svg>
  );
}

function PostsIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17" cy="7" r="1" fill="currentColor" />
    </svg>
  );
}

function RulesIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <path d="M5 4h14v16H5z" />
      <path d="M8 8h8" />
      <path d="M8 12h8" />
      <path d="M8 16h5" />
      <circle cx="17" cy="16" r="1.5" fill="currentColor" />
    </svg>
  );
}

function PlaygroundIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <path d="M5 4h14v12H5z" />
      <path d="M5 16v3h14v-3" />
      <path d="M9 9h6" />
      <path d="M9 12h4" />
      <circle cx="17" cy="20.5" r="0.6" fill="currentColor" />
    </svg>
  );
}

function FamilyIcon(): ReactElement {
  return (
    <svg {...SVG_PROPS}>
      <circle cx="9" cy="8" r="3" />
      <circle cx="17" cy="9.5" r="2.2" />
      <path d="M3 19c0-3 2.7-5.5 6-5.5s6 2.5 6 5.5" />
      <path d="M14.5 19c0-2.2 1.7-4 4-4 1 0 1.9.3 2.5.8" />
    </svg>
  );
}
