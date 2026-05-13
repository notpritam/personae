<!-- docs/plans/2026-05-13-phase-7-mbs-dashboard.md -->
<!-- Phase 7: Curator dashboard (multi-platform). Approved 2026-05-13. Visual style inspired by Meta Business Suite; IA is platform-agnostic. -->

# Phase 7 — Curator Dashboard

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` to implement this plan task-by-task.

**Goal:** Refactor `apps/web` into a **platform-agnostic curator** — one dashboard the user manages every connected social platform from. Today that's only Meta Business Suite (Instagram + Facebook + WhatsApp via the browser extension); the layout is built so a future X / TikTok / YouTube / LinkedIn connector just plugs into the same surfaces (Inbox, Content, Approvals) without UI rework.

**Top-level flow:**

```
Home          Persona overview + cross-platform stats + recent activity
Inbox         Unified DM thread list across all connected platforms (platform-badged)
Approvals     HIL queue — drafts (replies + scheduled posts) waiting for user OK when auto-send is off
Content       Cross-platform composer + post timeline (sent/scheduled/drafted) + images + files + memory + timeline
Connections   Manage which platforms are wired up; "Add platform" tiles for the rest
Settings      Personae preferences
```

**Architecture:**

- **Persistent `AppShell`** (sidebar + outlet) wraps every authenticated route via React Router nested routes.
- **Selected persona** is one global axis — `useSelectedAvatar()` hook, localStorage-backed, defaults to most-recently-updated.
- **Platform is the other axis** — a `Platform` union (already in `@personae/types`) + `useConnectors(avatar)` hook that reports which platforms are connected for the active persona. Every cross-platform surface (Inbox, Approvals, Content) consumes from `useConnectors` and renders a `<PlatformBadge />` per row so the user always knows the source.
- **Approvals queue is a UI-first stub for this phase.** It calls `/api/avatars/:name/approvals` and lists items returned. If the server doesn't have that endpoint yet (it doesn't), the page renders an "empty queue" state and a note that wiring to draft persistence ships in Phase 8. The UI contract is locked in now so the backend can fill it in later without UI churn.
- **Existing per-avatar tabs (Overview/Timeline/Memory/Images/Posts/Files) are retired.** Posts/Images/Files/Memory/Timeline fold into Content sub-tabs; the Overview/StatePanel bits fold into the Home header card.

**Tech Stack:** React 19, react-router-dom v6, Tailwind, existing `@personae/types` + `lib/api.ts`. No new deps.

---

## File Structure

**Create:**

Hooks

- `apps/web/src/hooks/use-selected-avatar.ts` — localStorage-backed persona selection
- `apps/web/src/hooks/use-connectors.ts` — per-avatar list of connected platforms + their state
- `apps/web/src/hooks/context.md`

Shell

- `apps/web/src/components/app-shell.tsx` — Layout w/ sidebar + `<Outlet />`
- `apps/web/src/components/sidebar.tsx`
- `apps/web/src/components/persona-switcher.tsx`
- `apps/web/src/components/sidebar-nav-item.tsx`
- `apps/web/src/components/coming-soon.tsx`

Platform primitives

- `apps/web/src/components/platform-badge.tsx` — colored chip w/ platform name + icon
- `apps/web/src/components/platform-filter.tsx` — multi-select chip group for filtering by platform

Home

- `apps/web/src/components/home-header-card.tsx`
- `apps/web/src/components/quick-actions-row.tsx`
- `apps/web/src/components/todo-section.tsx` — unread DMs across all connected platforms + pending approvals
- `apps/web/src/components/recent-activity-feed.tsx` — cross-platform recent posts + new threads

Approvals

- `apps/web/src/components/approval-card.tsx` — single pending draft (reply or post) with Approve / Reject / Edit / Open thread

Connections

- `apps/web/src/components/connection-card.tsx` — single platform tile

Routes

- `apps/web/src/routes/home.tsx`
- `apps/web/src/routes/inbox.tsx`
- `apps/web/src/routes/approvals.tsx`
- `apps/web/src/routes/content.tsx`
- `apps/web/src/routes/connections.tsx`
- `apps/web/src/routes/settings.tsx`

**Modify:**

- `apps/web/src/App.tsx` — Route table rewired around `AppShell`
- `apps/web/src/lib/api.ts` — Add typed wrappers: `getDmState`, `listInboxThreads`, `listApprovals`, `decideApproval`, `getConnectors`

**Delete:**

- `apps/web/src/routes/dashboard.tsx`
- `apps/web/src/routes/avatar-detail.tsx`
- `apps/web/src/components/tabs.tsx` (replaced by inline sub-tab strips inside Content)
- `apps/web/src/components/avatar-card.tsx` (no longer used after Home gets the persona header card)

**Keep unchanged:**

- `apps/web/src/components/{chat-panel,image-library,memory-section,post-composer,state-panel,timeline-section}.tsx`
- `apps/web/src/routes/{onboarding,avatar-wizard}.tsx`
- `apps/web/src/lib/cn.ts`

---

## Data contracts the frontend depends on

Front-end-only contracts assumed by this plan. Anything missing on the backend today is stubbed (call returns 404 → frontend shows empty state). Backend wiring lands in Phase 8.

| Endpoint                                                                                                          | Status                                                             | Used by                             |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------- |
| `GET /api/avatars`                                                                                                | exists                                                             | shell                               |
| `GET /api/avatars/:name`                                                                                          | exists                                                             | Home, Content                       |
| `GET /api/avatars/:name/dm/:platform/state`                                                                       | exists (Phase 6)                                                   | Home to-do, Inbox                   |
| `GET /api/avatars/:name/dm/:platform/threads`                                                                     | **stub** — returns `[]` if 404                                     | Inbox                               |
| `GET /api/avatars/:name/connectors`                                                                               | **stub** — frontend computes from `/avatars/:name` + config if 404 | Connections, Inbox, Content filters |
| `GET /api/avatars/:name/approvals`                                                                                | **stub** — returns `[]` if 404                                     | Approvals, Home to-do               |
| `POST /api/avatars/:name/approvals/:id/decide` (body `{ decision: "approve" \| "reject", edited_text?: string }`) | **stub** — frontend disables button if 404                         | Approvals                           |
| `GET /api/extension/status`                                                                                       | exists (Phase 6)                                                   | Connections, Settings               |
| `GET /api/config`, `PUT /api/config`                                                                              | exists                                                             | Settings                            |

**Platform union (frontend mirror of `@personae/types` Platform):**

```ts
type Platform = "instagram" | "facebook" | "whatsapp" | "x" | "tiktok" | "youtube" | "linkedin";
```

Only `instagram | facebook | whatsapp` are "live" today (Meta Business Suite connector). The rest are render-able placeholders on the Connections page with an "Available soon" state. `PlatformBadge` accepts the full union so no UI change is needed when a new connector ships.

---

## Tasks

### Task 1: `useSelectedAvatar` hook

**Files:**

- Create: `apps/web/src/hooks/use-selected-avatar.ts`
- Create: `apps/web/src/hooks/context.md`
- Create: `apps/web/tests/use-selected-avatar.test.ts`

- [ ] **Step 1: Write failing test**

```ts
import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useSelectedAvatar } from "../src/hooks/use-selected-avatar.js";

const AVATARS = [
  { name: "alice", tagline: "", created_at: "2026-01-01", updated_at: "2026-05-01" },
  { name: "bob", tagline: "", created_at: "2026-02-01", updated_at: "2026-05-10" },
  { name: "carol", tagline: "", created_at: "2026-03-01", updated_at: "2026-04-20" },
];

beforeEach(() => localStorage.clear());

describe("useSelectedAvatar", () => {
  it("defaults to most recently updated when nothing stored", () => {
    const { result } = renderHook(() => useSelectedAvatar(AVATARS));
    expect(result.current.selected).toBe("bob");
  });
  it("honors localStorage when avatar still exists", () => {
    localStorage.setItem("personae.selected_avatar", "alice");
    const { result } = renderHook(() => useSelectedAvatar(AVATARS));
    expect(result.current.selected).toBe("alice");
  });
  it("falls back to default when stored avatar was deleted", () => {
    localStorage.setItem("personae.selected_avatar", "deleted");
    const { result } = renderHook(() => useSelectedAvatar(AVATARS));
    expect(result.current.selected).toBe("bob");
  });
  it("setSelected persists to localStorage", () => {
    const { result } = renderHook(() => useSelectedAvatar(AVATARS));
    act(() => result.current.setSelected("carol"));
    expect(result.current.selected).toBe("carol");
    expect(localStorage.getItem("personae.selected_avatar")).toBe("carol");
  });
  it("returns null when avatars list is empty", () => {
    const { result } = renderHook(() => useSelectedAvatar([]));
    expect(result.current.selected).toBe(null);
  });
});
```

- [ ] **Step 2: Verify it fails** — `pnpm vitest run tests/use-selected-avatar.test.ts` → FAIL.

- [ ] **Step 3: Implement**

```ts
// apps/web/src/hooks/use-selected-avatar.ts
// localStorage-backed active-persona selection. Default = most recently updated.

import { useCallback, useEffect, useState } from "react";
import type { AvatarSummary } from "../lib/api.js";

const STORAGE_KEY = "personae.selected_avatar";

function pickDefault(avatars: AvatarSummary[]): string | null {
  if (avatars.length === 0) return null;
  return [...avatars].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0].name;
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
```

- [ ] **Step 4: Add `hooks/context.md`**

```md
<!-- apps/web/src/hooks/context.md -->
<!-- Custom hooks shared across routes/components. -->

# hooks

- `use-selected-avatar.ts` — Active persona selection, localStorage `personae.selected_avatar`, defaults to most recent.
- `use-connectors.ts` — Per-avatar connected-platform list & state.
```

- [ ] **Step 5: Tests pass** — `pnpm vitest run tests/use-selected-avatar.test.ts` → 5/5.

- [ ] **Step 6: Commit** — `git commit -m "feat(phase-7): useSelectedAvatar hook"`.

---

### Task 2: Platform primitives + `useConnectors` hook

**Files:**

- Create: `apps/web/src/components/platform-badge.tsx`
- Create: `apps/web/src/components/platform-filter.tsx`
- Create: `apps/web/src/hooks/use-connectors.ts`
- Modify: `apps/web/src/lib/api.ts` (add `getConnectors`)

`useConnectors` reads `/api/avatars/:name/connectors` if present; if 404 it falls back to inspecting the avatar's `identity.json` + extension status to infer that Meta Business Suite is the only live connector.

- [ ] **Step 1: Extend `lib/api.ts`**

Add to the `api` object:

```ts
export type Platform =
  | "instagram"
  | "facebook"
  | "whatsapp"
  | "x"
  | "tiktok"
  | "youtube"
  | "linkedin";

export interface Connector {
  platform: Platform;
  connected: boolean;
  // optional connector-specific status, e.g. extension pairing for Meta
  via?: "meta_business_suite_extension" | "oauth" | "api_key";
  last_seen_at?: string | null;
}

// add to api object:
getConnectors: (name: string): Promise<Connector[]> =>
  req(`/avatars/${encodeURIComponent(name)}/connectors`),
```

If the endpoint returns 404 the wrapper throws — caller must catch and fall back.

- [ ] **Step 2: `PlatformBadge`**

```tsx
// apps/web/src/components/platform-badge.tsx
import type { ReactElement } from "react";
import type { Platform } from "../lib/api.js";

const STYLES: Record<Platform, { bg: string; fg: string; label: string }> = {
  instagram: { bg: "bg-pink-100", fg: "text-pink-700", label: "Instagram" },
  facebook: { bg: "bg-blue-100", fg: "text-blue-700", label: "Facebook" },
  whatsapp: { bg: "bg-green-100", fg: "text-green-700", label: "WhatsApp" },
  x: { bg: "bg-gray-200", fg: "text-gray-900", label: "X" },
  tiktok: { bg: "bg-zinc-100", fg: "text-zinc-900", label: "TikTok" },
  youtube: { bg: "bg-red-100", fg: "text-red-700", label: "YouTube" },
  linkedin: { bg: "bg-sky-100", fg: "text-sky-700", label: "LinkedIn" },
};

export function PlatformBadge({ platform }: { platform: Platform }): ReactElement {
  const s = STYLES[platform];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${s.bg} ${s.fg}`}>
      {s.label}
    </span>
  );
}
```

- [ ] **Step 3: `PlatformFilter` (multi-select chip group)**

```tsx
// apps/web/src/components/platform-filter.tsx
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
```

- [ ] **Step 4: `useConnectors` hook**

```ts
// apps/web/src/hooks/use-connectors.ts
import { useEffect, useState } from "react";
import { api, type Connector, type Platform } from "../lib/api.js";

const META_PLATFORMS: Platform[] = ["instagram", "facebook", "whatsapp"];
const FUTURE_PLATFORMS: Platform[] = ["x", "tiktok", "youtube", "linkedin"];

export function useConnectors(avatarName: string | null): {
  connectors: Connector[];
  loaded: boolean;
} {
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (avatarName === null) {
      setConnectors([]);
      setLoaded(true);
      return;
    }
    setLoaded(false);
    api
      .getConnectors(avatarName)
      .then((list) => setConnectors(list))
      .catch(async () => {
        // Fallback: assume Meta connector is the only one wired, inferred from extension pairing
        const ext = await fetch("/api/extension/status")
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        const metaConnected = ext !== null && ext.connected === true && ext.paired_avatar === avatarName;
        const list: Connector[] = [
          ...META_PLATFORMS.map((p) => ({
            platform: p,
            connected: metaConnected,
            via: "meta_business_suite_extension" as const,
          })),
          ...FUTURE_PLATFORMS.map((p) => ({ platform: p, connected: false })),
        ];
        setConnectors(list);
      })
      .finally(() => setLoaded(true));
  }, [avatarName]);

  return { connectors, loaded };
}
```

- [ ] **Step 5: Commit** — `git commit -m "feat(phase-7): platform primitives + useConnectors hook"`.

---

### Task 3: Sidebar + AppShell

**Files:**

- Create: `apps/web/src/components/sidebar-nav-item.tsx`
- Create: `apps/web/src/components/persona-switcher.tsx`
- Create: `apps/web/src/components/sidebar.tsx`
- Create: `apps/web/src/components/app-shell.tsx`
- Create: `apps/web/src/components/coming-soon.tsx`

Sidebar nav order:

```
Home          (live)
Inbox         (live)
Approvals     (live; badge shows pending count)
Content       (live)
Connections   (live)
─────────
Notifications (stub)
Insights      (stub)
─────────
Settings
```

- [ ] **Step 1: `SidebarNavItem` with optional badge slot**

```tsx
// apps/web/src/components/sidebar-nav-item.tsx
import { NavLink } from "react-router-dom";
import type { ReactElement, ReactNode } from "react";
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
```

- [ ] **Step 2: `PersonaSwitcher`** — same as drafted in v1 of this plan (avatar dropdown + "+ Create new persona").

```tsx
// apps/web/src/components/persona-switcher.tsx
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
          {current ? current.name[0]?.toUpperCase() : "?"}
        </div>
        <div className="flex-1 text-left truncate text-sm font-medium">
          {current ? `@${current.name}` : "No persona"}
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
                {a.name[0]?.toUpperCase()}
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
```

- [ ] **Step 3: `Sidebar` with Approvals badge wired to `/api/avatars/:name/approvals`**

```tsx
// apps/web/src/components/sidebar.tsx
import { useEffect, useState, type ReactElement } from "react";
import type { AvatarSummary } from "../lib/api.js";
import { PersonaSwitcher } from "./persona-switcher.js";
import { SidebarNavItem } from "./sidebar-nav-item.js";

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

  useEffect(() => {
    if (selected === null) {
      setPendingCount(0);
      return;
    }
    fetch(`/api/avatars/${encodeURIComponent(selected)}/approvals`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list: unknown[]) => setPendingCount(Array.isArray(list) ? list.length : 0))
      .catch(() => setPendingCount(0));
  }, [selected]);

  return (
    <aside className="w-60 bg-white border-r border-gray-200 flex flex-col h-screen sticky top-0">
      <div className="p-3 border-b border-gray-100">
        <div className="px-3 py-2 text-sm font-semibold text-gray-900">Personae</div>
        <PersonaSwitcher avatars={avatars} selected={selected} onSelect={onSelect} />
      </div>
      <nav className="flex-1 px-2 py-3 space-y-1 overflow-y-auto">
        <SidebarNavItem to="/" icon={<HomeIcon />} label="Home" />
        <SidebarNavItem to="/inbox" icon={<InboxIcon />} label="Inbox" />
        <SidebarNavItem
          to="/approvals"
          icon={<CheckIcon />}
          label="Approvals"
          badge={
            pendingCount > 0 ? (
              <span className="text-xs font-semibold bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full">
                {pendingCount}
              </span>
            ) : undefined
          }
        />
        <SidebarNavItem to="/content" icon={<GridIcon />} label="Content" />
        <SidebarNavItem to="/connections" icon={<PlugIcon />} label="Connections" />
        <div className="my-2 border-t border-gray-100" />
        <SidebarNavItem to="/notifications" icon={<BellIcon />} label="Notifications" disabled />
        <SidebarNavItem to="/insights" icon={<ChartIcon />} label="Insights" disabled />
      </nav>
      <div className="px-2 py-3 border-t border-gray-100 space-y-1">
        <SidebarNavItem to="/settings" icon={<GearIcon />} label="Settings" />
      </div>
    </aside>
  );
}

// (inline icons — HomeIcon/InboxIcon/CheckIcon/GridIcon/PlugIcon/BellIcon/ChartIcon/GearIcon — implementer to add concise SVGs)
```

- [ ] **Step 4: `AppShell`**

```tsx
// apps/web/src/components/app-shell.tsx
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

  return (
    <div className="flex min-h-screen bg-gray-50">
      <Sidebar avatars={avatars} selected={selected} onSelect={setSelected} />
      <main className="flex-1 min-w-0">
        <Outlet context={{ selectedAvatar: selected, avatars, reloadAvatars } satisfies AppShellContext} />
      </main>
    </div>
  );
}

export function useAppShell(): AppShellContext {
  return useOutletContext<AppShellContext>();
}
```

- [ ] **Step 5: `ComingSoon`**

```tsx
// apps/web/src/components/coming-soon.tsx
import type { ReactElement } from "react";

export function ComingSoon({ title }: { title: string }): ReactElement {
  return (
    <div className="p-12 max-w-2xl mx-auto text-center">
      <h1 className="text-2xl font-semibold mb-2">{title}</h1>
      <p className="text-gray-600">Coming soon.</p>
    </div>
  );
}
```

- [ ] **Step 6: Commit** — `git commit -m "feat(phase-7): Sidebar + PersonaSwitcher + AppShell"`.

---

### Task 4: Rewire routes in `App.tsx`

**Files:**

- Modify: `apps/web/src/App.tsx`

```tsx
// apps/web/src/App.tsx
import { type ReactElement } from "react";
import { Route, Routes } from "react-router-dom";
import { AppShell } from "./components/app-shell.js";
import { ComingSoon } from "./components/coming-soon.js";
import { Onboarding } from "./routes/onboarding.js";
import { AvatarWizard } from "./routes/avatar-wizard.js";
import { Home } from "./routes/home.js";
import { Inbox } from "./routes/inbox.js";
import { Approvals } from "./routes/approvals.js";
import { Content } from "./routes/content.js";
import { Connections } from "./routes/connections.js";
import { Settings } from "./routes/settings.js";

export function App(): ReactElement {
  return (
    <Routes>
      <Route path="/onboarding" element={<Onboarding />} />
      <Route path="/avatars/new" element={<AvatarWizard />} />
      <Route element={<AppShell />}>
        <Route path="/" element={<Home />} />
        <Route path="/inbox" element={<Inbox />} />
        <Route path="/approvals" element={<Approvals />} />
        <Route path="/content" element={<Content />} />
        <Route path="/connections" element={<Connections />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/notifications" element={<ComingSoon title="Notifications" />} />
        <Route path="/insights" element={<ComingSoon title="Insights" />} />
      </Route>
    </Routes>
  );
}
```

Build will fail until Tasks 5-9 ship — that's expected; do not skip the commit. Commit message: `chore(phase-7): wire AppShell route table (page bodies follow)`.

---

### Task 5: `Home` route

**Files:**

- Create: `apps/web/src/routes/home.tsx`
- Create: `apps/web/src/components/home-header-card.tsx`
- Create: `apps/web/src/components/quick-actions-row.tsx`
- Create: `apps/web/src/components/todo-section.tsx`
- Create: `apps/web/src/components/recent-activity-feed.tsx`

`TodoSection` aggregates across **all connected platforms** (uses `useConnectors`) — not hardcoded to Instagram.

- [ ] **Step 1: `HomeHeaderCard`** — avatar pic, `@name`, tagline, timezone/locale, connector summary chip ("3 of 7 platforms connected").

- [ ] **Step 2: `QuickActionsRow`** — Create Post (→ `/content?tab=posts`), Create Reel/Ad/Story disabled with `title="Coming soon"`.

- [ ] **Step 3: `TodoSection`**

```tsx
// apps/web/src/components/todo-section.tsx
import { useEffect, useState, type ReactElement } from "react";
import { useConnectors } from "../hooks/use-connectors.js";
import { PlatformBadge } from "./platform-badge.js";
import type { Platform } from "../lib/api.js";

export function TodoSection({ avatarName }: { avatarName: string }): ReactElement {
  const { connectors } = useConnectors(avatarName);
  const [unreadByPlatform, setUnreadByPlatform] = useState<Map<Platform, number>>(new Map());
  const [pendingApprovals, setPendingApprovals] = useState<number>(0);

  const liveConnectors = connectors.filter((c) => c.connected);

  useEffect(() => {
    Promise.all(
      liveConnectors.map((c) =>
        fetch(`/api/avatars/${encodeURIComponent(avatarName)}/dm/${c.platform}/state`)
          .then((r) => (r.ok ? r.json() : { unread_count: 0 }))
          .then((s) => [c.platform, typeof s.unread_count === "number" ? s.unread_count : 0] as const)
          .catch(() => [c.platform, 0] as const),
      ),
    ).then((entries) => setUnreadByPlatform(new Map(entries)));

    fetch(`/api/avatars/${encodeURIComponent(avatarName)}/approvals`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list: unknown[]) => setPendingApprovals(Array.isArray(list) ? list.length : 0))
      .catch(() => setPendingApprovals(0));
  }, [avatarName, liveConnectors.length]);

  return (
    <section className="bg-white rounded-2xl border border-gray-200 p-6">
      <h2 className="text-base font-semibold mb-1">To-do list</h2>
      <p className="text-sm text-gray-600 mb-4">
        Unread messages, drafts awaiting approval, and items that need your attention.
      </p>

      <div className="flex items-center justify-between py-2 border-t border-gray-100">
        <span className="text-sm font-medium">Drafts awaiting approval</span>
        <span className="text-sm font-semibold">{pendingApprovals}</span>
      </div>

      {liveConnectors.map((c) => (
        <div key={c.platform} className="flex items-center justify-between py-2 border-t border-gray-100">
          <div className="flex items-center gap-2">
            <PlatformBadge platform={c.platform} />
            <span className="text-sm">Unread messages</span>
          </div>
          <span className="text-sm font-medium">{unreadByPlatform.get(c.platform) ?? "—"}</span>
        </div>
      ))}
      {liveConnectors.length === 0 && (
        <div className="py-3 text-sm text-gray-500 border-t border-gray-100">
          No platforms connected yet. Visit{" "}
          <a href="/connections" className="text-blue-600 hover:underline">
            Connections
          </a>
          .
        </div>
      )}
    </section>
  );
}
```

- [ ] **Step 4: `RecentActivityFeed`** — fetches `listInboxThreads` for each live connector, merges, takes top 5 by most-recent activity, renders each row with platform badge + snippet + timestamp. If endpoint not implemented (404), shows "No recent activity" empty state.

- [ ] **Step 5: `Home` route composing the four sections.**

- [ ] **Step 6: Commit** — `git commit -m "feat(phase-7): Home page (header, actions, cross-platform to-do, activity feed)"`.

---

### Task 6: `Inbox` route (unified, platform-badged)

**Files:**

- Create: `apps/web/src/routes/inbox.tsx`

UI:

- Left rail (~30%): platform filter chips at top, then thread list (each row: avatar, snippet, timestamp, **platform badge**)
- Right pane: when a thread is selected, show transcript + a composer for replying

For Phase 7 the right pane reuses `ChatPanel` (existing component, see `apps/web/src/components/chat-panel.tsx`) — read it first to confirm the prop shape and adapt. Threads come from `GET /api/avatars/:name/dm/:platform/threads`; if that endpoint returns 404 today, the list shows "Inbox wiring lands in Phase 8" and the right pane is empty.

Sketch:

```tsx
// apps/web/src/routes/inbox.tsx
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { useConnectors } from "../hooks/use-connectors.js";
import { PlatformBadge } from "../components/platform-badge.js";
import { PlatformFilter } from "../components/platform-filter.js";
import type { Platform } from "../lib/api.js";

interface ThreadRow {
  platform: Platform;
  thread_id: string;
  participant: string;
  snippet: string;
  last_activity_at: string | null;
  unread: number;
}

export function Inbox(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const { connectors } = useConnectors(selectedAvatar);
  const liveConnectors = connectors.filter((c) => c.connected);
  const available = useMemo(() => liveConnectors.map((c) => c.platform), [liveConnectors]);
  const [selected, setSelected] = useState<Set<Platform>>(new Set(available));
  const [threads, setThreads] = useState<ThreadRow[]>([]);
  const [activeThread, setActiveThread] = useState<ThreadRow | null>(null);

  // Re-sync filter chips when connectors change
  useEffect(() => setSelected(new Set(available)), [available.join(",")]);

  // Fetch threads from each live + selected platform, merge
  useEffect(() => {
    if (selectedAvatar === null) return;
    const platforms = [...selected];
    Promise.all(
      platforms.map((p) =>
        fetch(`/api/avatars/${encodeURIComponent(selectedAvatar)}/dm/${p}/threads`)
          .then((r) => (r.ok ? r.json() : []))
          .then((list: ThreadRow[]) => list.map((t) => ({ ...t, platform: p })))
          .catch(() => [] as ThreadRow[]),
      ),
    ).then((groups) => {
      const merged = groups.flat();
      merged.sort((a, b) => (b.last_activity_at ?? "").localeCompare(a.last_activity_at ?? ""));
      setThreads(merged);
    });
  }, [selectedAvatar, [...selected].sort().join(",")]);

  if (selectedAvatar === null) return <div className="p-8">Pick a persona first.</div>;

  return (
    <div className="grid grid-cols-[minmax(280px,30%)_1fr] h-screen">
      <aside className="border-r border-gray-200 bg-white overflow-y-auto">
        <div className="p-4 border-b border-gray-100">
          <h1 className="text-lg font-semibold mb-3">Inbox</h1>
          <PlatformFilter available={available} selected={selected} onChange={setSelected} />
        </div>
        {threads.length === 0 ? (
          <div className="p-6 text-sm text-gray-500">
            No threads yet. Backend thread index ships in Phase 8.
          </div>
        ) : (
          <ul>
            {threads.map((t) => (
              <li key={`${t.platform}:${t.thread_id}`}>
                <button
                  type="button"
                  onClick={() => setActiveThread(t)}
                  className={`w-full text-left px-4 py-3 border-b border-gray-100 hover:bg-gray-50 ${
                    activeThread?.thread_id === t.thread_id ? "bg-blue-50" : ""
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <PlatformBadge platform={t.platform} />
                    <span className="text-sm font-medium truncate">{t.participant}</span>
                    {t.unread > 0 && (
                      <span className="ml-auto text-xs bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded-full">
                        {t.unread}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-gray-600 truncate">{t.snippet}</div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className="bg-gray-50 flex items-center justify-center">
        {activeThread === null ? (
          <div className="text-sm text-gray-500">Pick a thread to read or reply.</div>
        ) : (
          <ThreadDetailPlaceholder thread={activeThread} avatarName={selectedAvatar} />
        )}
      </section>
    </div>
  );
}

function ThreadDetailPlaceholder({
  thread,
  avatarName,
}: {
  thread: ThreadRow;
  avatarName: string;
}): ReactElement {
  // For Phase 7, reuse ChatPanel — read its props and adapt. If integration is non-trivial,
  // render a minimal placeholder noting that full thread view lands in Phase 8.
  return (
    <div className="w-full h-full p-6 overflow-y-auto bg-white">
      <div className="text-xs text-gray-500 mb-2">
        <PlatformBadge platform={thread.platform} /> · thread {thread.thread_id}
      </div>
      <h2 className="font-semibold mb-2">{thread.participant}</h2>
      <div className="text-sm text-gray-600">Phase 8 wires the real transcript + reply composer here.</div>
    </div>
  );
}
```

- [ ] **Step 1: Build it as above.**
- [ ] **Step 2: Commit** — `git commit -m "feat(phase-7): unified Inbox with platform filter"`.

---

### Task 7: `Approvals` route — HIL queue

**Files:**

- Create: `apps/web/src/routes/approvals.tsx`
- Create: `apps/web/src/components/approval-card.tsx`

Data shape (the UI contract; backend fills it in Phase 8):

```ts
type ApprovalKind = "dm_reply" | "scheduled_post";
interface ApprovalItem {
  id: string;
  kind: ApprovalKind;
  platform: Platform;
  created_at: string;
  // For dm_reply:
  thread_id?: string;
  participant?: string;
  inbound_excerpt?: string;
  proposed_text: string;
  // For scheduled_post:
  caption?: string;
  scheduled_for?: string | null;
}
```

`ApprovalCard` shows the proposed text in an editable `<textarea>` (prefilled) plus **Approve & Send** / **Reject** buttons; calls `POST /api/avatars/:name/approvals/:id/decide` with `{ decision, edited_text? }`. On 404 the buttons are disabled and a small note says "Approval API ships in Phase 8 — UI ready."

- [ ] **Step 1: `ApprovalCard`** — see scaffold below.

```tsx
// apps/web/src/components/approval-card.tsx
import { useState, type ReactElement } from "react";
import type { Platform } from "../lib/api.js";
import { PlatformBadge } from "./platform-badge.js";

export interface ApprovalItem {
  id: string;
  kind: "dm_reply" | "scheduled_post";
  platform: Platform;
  created_at: string;
  thread_id?: string;
  participant?: string;
  inbound_excerpt?: string;
  proposed_text: string;
  caption?: string;
  scheduled_for?: string | null;
}

export function ApprovalCard({
  avatarName,
  item,
  onResolved,
}: {
  avatarName: string;
  item: ApprovalItem;
  onResolved: (id: string) => void;
}): ReactElement {
  const [text, setText] = useState(item.proposed_text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decide = async (decision: "approve" | "reject"): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/avatars/${encodeURIComponent(avatarName)}/approvals/${encodeURIComponent(item.id)}/decide`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ decision, edited_text: decision === "approve" ? text : undefined }),
        },
      );
      if (!res.ok) throw new Error(`${res.status}`);
      onResolved(item.id);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="bg-white border border-gray-200 rounded-2xl p-5">
      <header className="flex items-center gap-2 mb-3">
        <PlatformBadge platform={item.platform} />
        <span className="text-xs text-gray-500 uppercase tracking-wide">
          {item.kind === "dm_reply" ? "DM reply" : "Scheduled post"}
        </span>
        <span className="ml-auto text-xs text-gray-400">{item.created_at}</span>
      </header>

      {item.kind === "dm_reply" && (
        <div className="mb-3 text-sm">
          <div className="text-xs text-gray-500 mb-1">
            To <span className="font-medium">{item.participant ?? "(unknown)"}</span>, in reply to:
          </div>
          <blockquote className="bg-gray-50 border-l-2 border-gray-300 pl-3 py-1 text-gray-700">
            {item.inbound_excerpt ?? "(no excerpt)"}
          </blockquote>
        </div>
      )}

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        className="w-full border border-gray-200 rounded-lg p-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
      />

      {error !== null && <div className="text-xs text-red-600 mt-2">{error}</div>}

      <div className="flex gap-2 mt-3">
        <button
          type="button"
          onClick={() => decide("approve")}
          disabled={busy}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm disabled:opacity-50"
        >
          Approve & send
        </button>
        <button
          type="button"
          onClick={() => decide("reject")}
          disabled={busy}
          className="px-4 py-2 border border-gray-200 text-gray-700 rounded-lg text-sm disabled:opacity-50"
        >
          Reject
        </button>
      </div>
    </article>
  );
}
```

- [ ] **Step 2: `Approvals` route**

```tsx
// apps/web/src/routes/approvals.tsx
import { useEffect, useState, type ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { ApprovalCard, type ApprovalItem } from "../components/approval-card.js";

export function Approvals(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const [items, setItems] = useState<ApprovalItem[] | null>(null);
  const [backendReady, setBackendReady] = useState(true);

  const load = (): void => {
    if (selectedAvatar === null) return;
    fetch(`/api/avatars/${encodeURIComponent(selectedAvatar)}/approvals`)
      .then((r) => {
        if (r.status === 404) {
          setBackendReady(false);
          return [];
        }
        setBackendReady(true);
        return r.ok ? r.json() : [];
      })
      .then((list) => setItems(Array.isArray(list) ? list : []))
      .catch(() => setItems([]));
  };

  useEffect(load, [selectedAvatar]);

  if (selectedAvatar === null) return <div className="p-8">Pick a persona first.</div>;

  return (
    <div className="p-8 max-w-3xl mx-auto">
      <h1 className="text-2xl font-semibold mb-1">Approvals</h1>
      <p className="text-sm text-gray-600 mb-6">
        When auto-send is off, AI-proposed replies and scheduled posts queue here for your review.
      </p>
      {!backendReady && (
        <div className="mb-4 text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-3">
          Backend approval queue ships in Phase 8. The UI is ready and will populate once endpoints are live.
        </div>
      )}
      {items === null ? (
        <div className="text-sm text-gray-500">loading…</div>
      ) : items.length === 0 ? (
        <div className="text-sm text-gray-500">Nothing pending. 🎉</div>
      ) : (
        <div className="space-y-4">
          {items.map((i) => (
            <ApprovalCard
              key={i.id}
              avatarName={selectedAvatar}
              item={i}
              onResolved={(id) => setItems((cur) => (cur ?? []).filter((x) => x.id !== id))}
            />
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Commit** — `git commit -m "feat(phase-7): Approvals HIL queue UI"`.

---

### Task 8: `Content` route with cross-platform sub-tabs

**Files:**

- Create: `apps/web/src/routes/content.tsx`

Sub-tabs: Posts | Images | Files | Memory | Timeline. Above the tab strip, a `PlatformFilter` chip group filters Posts and Timeline by source platform. Posts/Images/Files/Memory/Timeline reuse the existing components from `apps/web/src/components/`. URL state via `?tab=` so links/back-button work.

Read `apps/web/src/routes/avatar-detail.tsx` lines 80–286 first and port `FilesTab` body verbatim into a new `FilesPanel` sub-component (preserve any edit/save logic). Read `apps/web/src/components/post-composer.tsx` to confirm whether it already supports filtering by platform; if not, that filtering is best-effort for this phase — the chips can simply be visual and we wire real filtering in Phase 8.

- [ ] **Step 1: Build Content as described above.**
- [ ] **Step 2: Commit** — `git commit -m "feat(phase-7): Content route with cross-platform sub-tabs"`.

---

### Task 9: `Connections` route

**Files:**

- Create: `apps/web/src/routes/connections.tsx`
- Create: `apps/web/src/components/connection-card.tsx`

UI: grid of tiles, one per platform in the `Platform` union. Each tile shows:

- Platform badge + name
- Connection state: "Connected via Meta Business Suite extension" (live for instagram/facebook/whatsapp when extension is paired with this avatar), "Available soon" (for x/tiktok/youtube/linkedin)
- Action button: "Pair extension" (deep-link to `/onboarding`) for Meta when not connected; disabled for future platforms

```tsx
// apps/web/src/components/connection-card.tsx
import type { ReactElement } from "react";
import type { Connector } from "../lib/api.js";
import { PlatformBadge } from "./platform-badge.js";

export function ConnectionCard({
  connector,
  onPair,
}: {
  connector: Connector;
  onPair?: () => void;
}): ReactElement {
  const isMeta =
    connector.via === "meta_business_suite_extension" ||
    connector.platform === "instagram" ||
    connector.platform === "facebook" ||
    connector.platform === "whatsapp";

  return (
    <article className="bg-white border border-gray-200 rounded-2xl p-5">
      <div className="flex items-center gap-2 mb-3">
        <PlatformBadge platform={connector.platform} />
      </div>
      <div className="text-sm mb-3">
        {connector.connected ? (
          <span className="text-green-700">
            Connected
            {connector.via === "meta_business_suite_extension" ? " via Business Suite extension" : ""}
          </span>
        ) : isMeta ? (
          <span className="text-gray-600">Not paired with this persona.</span>
        ) : (
          <span className="text-gray-500">Available soon.</span>
        )}
      </div>
      {isMeta && !connector.connected && onPair !== undefined && (
        <button
          type="button"
          onClick={onPair}
          className="px-3 py-1.5 text-sm bg-blue-600 text-white rounded-lg"
        >
          Pair extension
        </button>
      )}
    </article>
  );
}
```

```tsx
// apps/web/src/routes/connections.tsx
import { useNavigate } from "react-router-dom";
import { type ReactElement } from "react";
import { useAppShell } from "../components/app-shell.js";
import { useConnectors } from "../hooks/use-connectors.js";
import { ConnectionCard } from "../components/connection-card.js";

export function Connections(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const { connectors, loaded } = useConnectors(selectedAvatar);
  const navigate = useNavigate();

  if (selectedAvatar === null) return <div className="p-8">Pick a persona first.</div>;
  if (!loaded) return <div className="p-8">loading…</div>;

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <h1 className="text-2xl font-semibold mb-1">Connections</h1>
      <p className="text-sm text-gray-600 mb-6">
        Wire @{selectedAvatar} up to the platforms it should curate.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {connectors.map((c) => (
          <ConnectionCard key={c.platform} connector={c} onPair={() => navigate("/onboarding")} />
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 1: Build as above.**
- [ ] **Step 2: Commit** — `git commit -m "feat(phase-7): Connections page (per-platform tiles)"`.

---

### Task 10: `Settings` route

**Files:**

- Create: `apps/web/src/routes/settings.tsx`

Move the bits of `Onboarding` that are actually settings (config view, extension status block) into a proper Settings page. Onboarding stays as the pairing flow at `/onboarding`.

```tsx
// apps/web/src/routes/settings.tsx
import { useEffect, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { api, type PersonaeConfig } from "../lib/api.js";

export function Settings(): ReactElement {
  const [config, setConfig] = useState<PersonaeConfig | null>(null);
  const [extStatus, setExtStatus] = useState<{ connected: boolean; paired_avatar: string | null } | null>(
    null,
  );

  useEffect(() => {
    api
      .getConfig()
      .then(setConfig)
      .catch(() => setConfig(null));
    fetch("/api/extension/status")
      .then((r) => (r.ok ? r.json() : null))
      .then(setExtStatus)
      .catch(() => setExtStatus(null));
  }, []);

  return (
    <div className="p-8 max-w-3xl mx-auto space-y-6">
      <h1 className="text-2xl font-semibold">Settings</h1>

      <section className="bg-white border border-gray-200 rounded-2xl p-6">
        <h2 className="font-semibold mb-3">Browser extension</h2>
        {extStatus === null ? (
          <div className="text-sm text-gray-500">loading…</div>
        ) : (
          <div className="text-sm">
            <div>
              Connected: <span className="font-medium">{extStatus.connected ? "yes" : "no"}</span>
            </div>
            <div>
              Paired avatar: <span className="font-medium">{extStatus.paired_avatar ?? "—"}</span>
            </div>
          </div>
        )}
        <Link to="/onboarding" className="inline-block mt-3 text-sm text-blue-600 hover:underline">
          Pair / re-pair extension →
        </Link>
      </section>

      <section className="bg-white border border-gray-200 rounded-2xl p-6">
        <h2 className="font-semibold mb-3">Preferences</h2>
        {config === null ? (
          <div className="text-sm text-gray-500">loading…</div>
        ) : (
          <pre className="text-xs bg-gray-50 border border-gray-200 rounded-lg p-3 overflow-auto">
            {JSON.stringify(config, null, 2)}
          </pre>
        )}
      </section>
    </div>
  );
}
```

- [ ] **Step 1: Build as above.**
- [ ] **Step 2: Commit** — `git commit -m "feat(phase-7): Settings page"`.

---

### Task 11: Retire dead files + update context.md

**Files:**

- Delete: `apps/web/src/routes/dashboard.tsx`
- Delete: `apps/web/src/routes/avatar-detail.tsx`
- Delete: `apps/web/src/components/tabs.tsx`
- Delete: `apps/web/src/components/avatar-card.tsx`
- Modify: `apps/web/src/routes/context.md`, `apps/web/src/components/context.md`

- [ ] **Step 1: Confirm zero imports remain**

```
grep -rn "routes/dashboard\|routes/avatar-detail\|components/tabs\|components/avatar-card" apps/web/src
```

Expected: zero hits.

- [ ] **Step 2: Delete files, update context.md.**
- [ ] **Step 3: Commit** — `git commit -m "chore(phase-7): retire dashboard + avatar-detail + Tabs + AvatarCard"`.

---

### Task 12: Build + smoke-test in browser

- [ ] **Step 1:** `cd apps/web && pnpm typecheck && pnpm build` → no errors.

- [ ] **Step 2:** Run dev server, walk through every route:
  1. Sidebar renders with `@sasaki_rin` selected by default; Approvals badge is 0 (no backend yet).
  2. Home: header card, action row (Create Post nav works; others tooltip "Coming soon"), to-do list with one row per connected platform + a "Drafts awaiting approval" row, recent activity feed empty state.
  3. Inbox: 3 platform chips (Instagram/Facebook/WhatsApp); thread list is empty with "ships in Phase 8" note; right pane shows pick-a-thread.
  4. Approvals: empty state w/ the "Phase 8" amber note.
  5. Content: 5 sub-tabs all render their components; `?tab=images` deep-link works.
  6. Connections: 3 Meta tiles (connected state matches `/api/extension/status`), 4 future-platform tiles in "Available soon".
  7. Settings: extension status JSON + config JSON.
  8. Stubbed nav (Notifications/Insights) shows "Coming soon".
  9. Switching persona updates Home / Inbox / Content / Connections immediately.
  10. "+ Create new persona" in the dropdown routes to `/avatars/new`.

- [ ] **Step 3:** Fix any bug inline; final commit `chore(phase-7): smoke-test fixes`.

---

## Self-review checklist (controller runs after writing the plan)

- [ ] Every IA element from the user's reframing is mapped to a task: curator/multi-platform → platform primitives + Connections (Tasks 2, 9); generic post timeline/old posts/posting → Content with sub-tabs (Task 8); reply from dashboard → Inbox (Task 6); approval board → Approvals + sidebar badge (Tasks 3, 7).
- [ ] Backend endpoints assumed by the plan are listed up-top with a "stub" marker so the implementer knows which ones return 404 today.
- [ ] `useAppShell` is defined in Task 3 and used in Tasks 5-10 — no forward references.
- [ ] `Platform` union is defined in Task 2 (in `lib/api.ts`) and consumed by `PlatformBadge`/`PlatformFilter`/`useConnectors`/Inbox/Approvals/Content/Connections.
- [ ] `FilesTab` logic from the retired `avatar-detail.tsx` is explicitly ported into Task 8 — not silently dropped.
- [ ] Approvals UI contract (`ApprovalItem` shape + `POST /approvals/:id/decide` body) is documented so the Phase 8 backend can match it.
- [ ] No task says "TBD" / "add later" / etc. Code blocks are present wherever an implementer needs to write code.
