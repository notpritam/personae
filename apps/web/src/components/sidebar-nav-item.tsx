// apps/web/src/components/sidebar-nav-item.tsx
// Single sidebar row: NavLink with active styling, optional trailing badge,
// or a disabled tooltip variant for "Coming soon" placeholders.

import type { ReactElement, ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { cn } from "../lib/cn.js";

export function SidebarNavItem({
  to,
  icon,
  label,
  badge,
  disabled = false,
}: {
  to: string;
  icon: ReactNode;
  label: string;
  badge?: ReactNode;
  disabled?: boolean;
}): ReactElement {
  const inner = (
    <>
      <span className="w-5 h-5 flex items-center justify-center">{icon}</span>
      <span className="flex-1 text-sm">{label}</span>
      {badge !== undefined && <span className="ml-auto">{badge}</span>}
    </>
  );
  if (disabled) {
    return (
      <div
        className="flex items-center gap-3 px-3 py-2 rounded-lg text-gray-400 cursor-not-allowed"
        title="Coming soon"
      >
        {inner}
      </div>
    );
  }
  return (
    <NavLink
      to={to}
      end={to === "/"}
      className={({ isActive }) =>
        cn(
          "flex items-center gap-3 px-3 py-2 rounded-lg transition-colors",
          isActive ? "bg-blue-50 text-blue-700 font-medium" : "text-gray-700 hover:bg-gray-50",
        )
      }
    >
      {inner}
    </NavLink>
  );
}
