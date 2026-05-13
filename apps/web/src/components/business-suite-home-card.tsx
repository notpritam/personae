// apps/web/src/components/business-suite-home-card.tsx
// Surfaces the latest Meta Business Suite Home snapshot scraped by the
// browser extension: profile header, unread-comments to-do list, and the
// recent-posts grid. Polls every 5s while the route is mounted.

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { api, type HomeSnapshot } from "../lib/api.js";

interface Props {
  avatarName: string;
}

function formatUpdated(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function compactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  return `${s.slice(0, n - 1).trim()}…`;
}

function postTypeBadge(t: HomeSnapshot["recent_posts"][number]["post_type"]): ReactElement {
  const label = t === "reel" ? "Reel" : t === "carousel" ? "Carousel" : "Post";
  const tone =
    t === "reel"
      ? "bg-purple-100 text-purple-700"
      : t === "carousel"
        ? "bg-amber-100 text-amber-700"
        : "bg-gray-100 text-gray-700";
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${tone}`}>
      {label}
    </span>
  );
}

export function BusinessSuiteHomeCard({ avatarName }: Props): ReactElement {
  const [snapshots, setSnapshots] = useState<HomeSnapshot[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchOnce = (): void => {
      api
        .listHomeSnapshots(avatarName)
        .then((snaps) => {
          if (cancelled) return;
          setSnapshots(snaps);
        })
        .catch(() => {
          if (cancelled) return;
          setSnapshots([]);
        });
    };
    fetchOnce();
    const id = setInterval(fetchOnce, 5_000);
    return (): void => {
      cancelled = true;
      clearInterval(id);
    };
  }, [avatarName]);

  // Just show the first snapshot for now (typically just Instagram).
  const snap = useMemo<HomeSnapshot | null>(() => snapshots?.[0] ?? null, [snapshots]);

  if (snapshots === null) {
    return (
      <section className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-500">
        Loading Business Suite home…
      </section>
    );
  }

  if (snap === null) {
    return (
      <section className="rounded-2xl border border-gray-200 bg-white p-6">
        <div className="text-sm font-semibold text-gray-700">Business Suite home</div>
        <div className="mt-1 text-xs text-gray-500">
          No snapshot yet — the browser extension hasn&apos;t scraped the Home page.
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
      <header className="flex items-center gap-4 px-6 py-4 border-b border-gray-100">
        {snap.profile.profile_image_url !== undefined && snap.profile.profile_image_url !== "" ? (
          <img
            src={snap.profile.profile_image_url}
            alt=""
            className="w-14 h-14 rounded-full object-cover bg-gray-100"
          />
        ) : (
          <div className="w-14 h-14 rounded-full bg-gradient-to-br from-indigo-400 to-purple-500 text-white text-lg font-semibold flex items-center justify-center">
            {snap.profile.handle.charAt(0).toUpperCase()}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="font-semibold truncate">{snap.profile.handle}</div>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-pink-100 text-pink-700 font-medium uppercase tracking-wide">
              {snap.profile.platform}
            </span>
          </div>
          <div className="text-xs text-gray-500 mt-0.5">
            {compactNumber(snap.insights.followers)} followers · updated {formatUpdated(snap.updated_at)}
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-2">
        {/* To-do section */}
        <div className="px-6 py-4 border-b lg:border-b-0 lg:border-r border-gray-100">
          <div className="flex items-baseline justify-between mb-2">
            <h3 className="text-sm font-semibold text-gray-800">To-do — unread comments</h3>
            {snap.todos.unread_comments_total > 0 && (
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-blue-500 text-white text-[11px] font-medium">
                {snap.todos.unread_comments_total}
              </span>
            )}
          </div>
          {snap.todos.comments.length === 0 ? (
            <div className="text-xs text-gray-500">Inbox zero. Nothing new to reply to.</div>
          ) : (
            <ul className="divide-y divide-gray-100 -mx-2">
              {snap.todos.comments.map((c) => (
                <li key={c.selected_item_id}>
                  <a
                    href={c.thread_url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-start gap-3 px-2 py-2.5 hover:bg-gray-50 rounded-md transition"
                  >
                    {c.post_thumbnail_url !== undefined && c.post_thumbnail_url !== "" ? (
                      <img
                        src={c.post_thumbnail_url}
                        alt=""
                        className="w-9 h-9 rounded object-cover bg-gray-100 shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded bg-gray-100 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold truncate">{c.commenter_handle}</span>
                        {c.and_others_text !== undefined && (
                          <span className="text-[11px] text-gray-500">{c.and_others_text}</span>
                        )}
                        <span className="ml-auto text-[11px] text-gray-400 shrink-0">
                          {c.timestamp_relative}
                        </span>
                      </div>
                      <div className="text-xs text-gray-600 line-clamp-2">{c.comment_text}</div>
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Recent posts */}
        <div className="px-6 py-4">
          <h3 className="text-sm font-semibold text-gray-800 mb-3">Recent posts</h3>
          {snap.recent_posts.length === 0 ? (
            <div className="text-xs text-gray-500">No recent posts.</div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {snap.recent_posts.slice(0, 6).map((p) => {
                const insightsUrl = p.insights_url;
                const inner = (
                  <div className="group flex flex-col gap-1.5">
                    <div className="relative aspect-square rounded-lg overflow-hidden bg-gray-100">
                      {p.thumbnail_url !== undefined && p.thumbnail_url !== "" ? (
                        <img
                          src={p.thumbnail_url}
                          alt=""
                          className="w-full h-full object-cover group-hover:scale-105 transition"
                        />
                      ) : null}
                      <div className="absolute top-1.5 left-1.5">{postTypeBadge(p.post_type)}</div>
                    </div>
                    {p.caption !== undefined && p.caption !== "" && (
                      <div className="text-[11px] text-gray-700 line-clamp-2">{truncate(p.caption, 80)}</div>
                    )}
                    {p.posted_at_text !== undefined && (
                      <div className="text-[10px] text-gray-400">{p.posted_at_text}</div>
                    )}
                  </div>
                );
                if (insightsUrl !== undefined && insightsUrl !== "") {
                  return (
                    <a
                      key={p.content_id}
                      href={insightsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block"
                    >
                      {inner}
                    </a>
                  );
                }
                return <div key={p.content_id}>{inner}</div>;
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
