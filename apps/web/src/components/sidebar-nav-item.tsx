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
  collapsed = false,
}: {
  to: string;
  icon: ReactNode;
  label: string;
  badge?: ReactNode;
  disabled?: boolean;
  /** Collapsed mode: icon-only, label hidden, native tooltip via title. */
  collapsed?: boolean;
}): ReactElement {
  const inner = collapsed ? (
    <span className="w-5 h-5 flex items-center justify-center relative">
      {icon}
      {badge !== undefined && (
        <span className="absolute -top-1.5 -right-1.5 scale-90 origin-top-right">{badge}</span>
      )}
    </span>
  ) : (
    <>
      <span className="w-5 h-5 flex items-center justify-center">{icon}</span>
      <span className="flex-1 text-sm">{label}</span>
      {badge !== undefined && <span className="ml-auto">{badge}</span>}
    </>
  );
  if (disabled) {
    return (
      <div
        className={cn(
          "flex items-center rounded-lg text-gray-400 cursor-not-allowed",
          collapsed ? "justify-center p-2" : "gap-3 px-3 py-2",
        )}
        title={collapsed ? `${label} — coming soon` : "Coming soon"}
      >
        {inner}
      </div>
    );
  }
  return (
    <NavLink
      to={to}
      end={to === "/"}
      title={collapsed ? label : undefined}
      className={({ isActive }) =>
        cn(
          "flex items-center rounded-lg transition-colors",
          collapsed ? "justify-center p-2" : "gap-3 px-3 py-2",
          isActive ? "bg-blue-50 text-blue-700 font-medium" : "text-gray-700 hover:bg-gray-50",
        )
      }
    >
      {inner}
    </NavLink>
  );
}
