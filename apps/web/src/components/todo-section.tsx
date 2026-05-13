// apps/web/src/components/todo-section.tsx
// Cross-platform to-do list for Home: pending approvals + unread DM counts
// per live connector.

import { useEffect, useState, type ReactElement } from "react";
import { useConnectors } from "../hooks/use-connectors.js";
import { PlatformBadge } from "./platform-badge.js";
import type { Platform } from "../lib/api.js";

export function TodoSection({ avatarName }: { avatarName: string }): ReactElement {
  const { connectors } = useConnectors(avatarName);
  const [unreadByPlatform, setUnreadByPlatform] = useState<Map<Platform, number>>(new Map());
  const [pendingApprovals, setPendingApprovals] = useState<number>(0);

  const liveConnectors = connectors.filter((c) => c.connected);
  const livePlatformsKey = liveConnectors
    .map((c) => c.platform)
    .sort()
    .join(",");

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      liveConnectors.map((c) =>
        fetch(`/api/avatars/${encodeURIComponent(avatarName)}/dm/${c.platform}/state`)
          .then((r) => (r.ok ? r.json() : { unread_count: 0 }))
          .then((s: unknown): readonly [Platform, number] => {
            const unread =
              typeof s === "object" &&
              s !== null &&
              "unread_count" in s &&
              typeof (s as { unread_count: unknown }).unread_count === "number"
                ? (s as { unread_count: number }).unread_count
                : 0;
            return [c.platform, unread] as const;
          })
          .catch((): readonly [Platform, number] => [c.platform, 0] as const),
      ),
    ).then((entries) => {
      if (!cancelled) setUnreadByPlatform(new Map(entries));
    });

    fetch(`/api/avatars/${encodeURIComponent(avatarName)}/approvals`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list: unknown) => {
        if (!cancelled) setPendingApprovals(Array.isArray(list) ? list.length : 0);
      })
      .catch(() => {
        if (!cancelled) setPendingApprovals(0);
      });

    return (): void => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatarName, livePlatformsKey]);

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
