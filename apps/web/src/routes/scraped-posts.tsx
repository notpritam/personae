// apps/web/src/routes/scraped-posts.tsx
// P1: lists Instagram posts scraped by the comments-monitor extension tab.
// Cards show thumbnail + caption preview + likes + comments + posted_at.
// Click → /scraped-posts/:id (post detail w/ context.md editor, comments
// list once P2 lands).

import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { useAppShell } from "../components/app-shell.js";
import { api, type ScrapedPostRow } from "../lib/api.js";
import { cn } from "../lib/cn.js";

type FilterKey = "all" | "has_pending" | "unreplied" | "sponsored" | "archived";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "has_pending", label: "Has pending" },
  { key: "unreplied", label: "Unreplied" },
  { key: "sponsored", label: "Sponsored" },
  { key: "archived", label: "Archived" },
];

function relativeTime(iso: string | null | undefined, utime?: number | null): string {
  const ms =
    utime !== null && utime !== undefined
      ? utime * 1000
      : iso !== null && iso !== undefined
        ? new Date(iso).getTime()
        : NaN;
  if (!Number.isFinite(ms)) return "—";
  const diffSec = Math.round((Date.now() - ms) / 1000);
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.round(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.round(diffSec / 3600)}h ago`;
  return `${Math.round(diffSec / 86_400)}d ago`;
}

function formatCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1)}k`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

export function ScrapedPosts(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const [posts, setPosts] = useState<ScrapedPostRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshErr, setRefreshErr] = useState<string | null>(null);

  useEffect(() => {
    if (selectedAvatar === null) {
      setPosts([]);
      setLoaded(true);
      return;
    }
    let cancelled = false;
    setLoaded(false);
    const fetchOnce = (): void => {
      api
        .listScrapedPosts(selectedAvatar)
        .then((list) => {
          if (cancelled) return;
          // Equality check to skip re-renders when nothing actually changed.
          setPosts((prev) => {
            if (prev.length !== list.length) return list;
            for (let i = 0; i < prev.length; i++) {
              const p = prev[i]!;
              const n = list[i]!;
              if (p.post_id !== n.post_id) return list;
              if (p.last_scraped_at !== n.last_scraped_at) return list;
              if (p.likes_count !== n.likes_count) return list;
              if (p.comments_count !== n.comments_count) return list;
              if (p.pending_count !== n.pending_count) return list;
              if (p.archived !== n.archived) return list;
              if (p.has_operator_context !== n.has_operator_context) return list;
            }
            return prev;
          });
          setLoaded(true);
        })
        .catch(() => {
          if (cancelled) return;
          setLoaded(true);
        });
    };
    fetchOnce();
    // 10s — faster than the 30min crawler cadence so a Refresh inbox click
    // surfaces results within one tick. Equality check above keeps the
    // re-render free when nothing changed.
    const id = setInterval(fetchOnce, 10_000);
    return (): void => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selectedAvatar]);

  // Imperatively refetch — used after the Refresh inbox button lands so we
  // don't wait a full 10s tick to see the new posts.
  const refetch = useCallback((): void => {
    if (selectedAvatar === null) return;
    void api
      .listScrapedPosts(selectedAvatar)
      .then((list) => setPosts(list))
      .catch(() => {});
  }, [selectedAvatar]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return posts
      .filter((p) => {
        // Archived posts are hidden from "all" — operator visits the Archived
        // chip explicitly. /scraped-posts API filters archived=0 by default,
        // so the Archived chip needs to fetch separately (TODO when archived
        // count grows enough to matter). For now, client-side filter only
        // surfaces active posts.
        if (filter === "archived") return p.archived;
        if (p.archived) return false;
        if (filter === "has_pending" && p.pending_count === 0) return false;
        if (filter === "unreplied" && p.replied_count > 0) return false;
        if (filter === "sponsored" && !p.is_sponsored) return false;
        return true;
      })
      .filter((p) => {
        if (q.length === 0) return true;
        return p.caption.toLowerCase().includes(q);
      });
  }, [posts, filter, search]);

  if (selectedAvatar === null) {
    return <div className="p-8 text-sm text-gray-500">Pick a persona first.</div>;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-8 py-5">
        <div className="max-w-6xl mx-auto flex items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-gray-900">Posts</h1>
            <p className="text-sm text-gray-500 mt-1">
              Instagram posts scraped from the comments inbox. Click a post to see its comments and add
              context.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                if (selectedAvatar === null || refreshing) return;
                setRefreshing(true);
                setRefreshErr(null);
                try {
                  await api.refreshAllScrapedPosts(selectedAvatar);
                  // Poll the list a few times over the next ~15s so the new
                  // posts surface as soon as the extension finishes its
                  // sequential click loop (3-5s per post).
                  for (let i = 1; i <= 4; i++) {
                    setTimeout(refetch, i * 4_000);
                  }
                } catch (e) {
                  setRefreshErr(e instanceof Error ? e.message : String(e));
                } finally {
                  setTimeout(() => setRefreshing(false), 3_000);
                }
              }}
              disabled={refreshing}
              className="text-xs px-3 py-1.5 border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-50 inline-flex items-center gap-1.5"
              title="Trigger the comments-inbox tab to re-scrape immediately"
            >
              {refreshing && (
                <span
                  aria-hidden
                  className="inline-block w-3 h-3 rounded-full border-2 border-gray-300 border-t-gray-600 animate-spin"
                />
              )}
              <span>{refreshing ? "Refreshing…" : "Refresh inbox"}</span>
            </button>
            {refreshErr !== null && <span className="text-[11px] text-red-500">{refreshErr}</span>}
            <input
              type="search"
              placeholder="Search captions…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="border border-gray-300 rounded px-3 py-1.5 text-sm w-64 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
        <div className="max-w-6xl mx-auto flex gap-2 mt-3">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={cn(
                "text-xs px-3 py-1.5 rounded-full font-medium transition-colors",
                filter === f.key
                  ? "bg-gray-900 text-white"
                  : "bg-white border border-gray-300 text-gray-700 hover:bg-gray-50",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-8 py-6">
        {!loaded ? (
          <div className="text-sm text-gray-500 italic">loading…</div>
        ) : filtered.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-lg p-8 text-center">
            <div className="text-sm text-gray-700 mb-1">No posts scraped yet.</div>
            <div className="text-xs text-gray-500">
              Make sure the extension is paired and the IG comments inbox tab is open in your browser. The
              crawler scrapes every 30 minutes.
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((p) => (
              <PostCard key={p.post_id} post={p} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function PostCard({ post }: { post: ScrapedPostRow }): ReactElement {
  return (
    <Link
      to={`/posts/${encodeURIComponent(post.post_id)}`}
      className="bg-white border border-gray-200 rounded-lg overflow-hidden hover:shadow-md hover:border-gray-300 transition-shadow flex flex-col"
    >
      <div className="aspect-square bg-gray-100 relative overflow-hidden">
        {/* Prefer the static thumbnail captured during the click loop. If
            it's missing, fall back to the media URL — works directly for
            photo posts (JPG), and for video posts we render a muted <video>
            so the card has something visible. */}
        {post.thumbnail_url !== null ? (
          <img
            src={post.thumbnail_url}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
            referrerPolicy="no-referrer"
            loading="lazy"
          />
        ) : post.media_url !== null && (post.media_type === "photo" || post.media_type === "carousel") ? (
          <img
            src={post.media_url}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
            referrerPolicy="no-referrer"
            loading="lazy"
          />
        ) : post.media_url !== null ? (
          <video
            src={post.media_url}
            muted
            playsInline
            preload="metadata"
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-gray-400 text-xs">
            no media
          </div>
        )}
        {post.pending_count > 0 && (
          <span className="absolute top-2 right-2 text-[10px] font-semibold bg-orange-500 text-white px-2 py-0.5 rounded-full">
            {post.pending_count} pending
          </span>
        )}
        {post.media_type !== null && post.media_type !== "photo" && post.media_type !== "unknown" && (
          <span className="absolute top-2 left-2 text-[10px] font-semibold bg-black/60 text-white px-1.5 py-0.5 rounded uppercase">
            {post.media_type}
          </span>
        )}
      </div>
      <div className="p-3 flex-1 flex flex-col gap-2">
        <div className="text-sm text-gray-900 line-clamp-2">{post.caption || "(no caption)"}</div>
        <div className="mt-auto flex items-center justify-between text-xs text-gray-500">
          <div className="flex items-center gap-3">
            <span title="Likes">❤️ {formatCount(post.likes_count)}</span>
            <span title="Comments">💬 {formatCount(post.comments_count)}</span>
            {post.replied_count > 0 && (
              <span title="Comments we replied to" className="text-emerald-700">
                ✓ {post.replied_count}
              </span>
            )}
          </div>
          <span>{relativeTime(post.posted_at_iso, post.posted_at_utime)}</span>
        </div>
      </div>
    </Link>
  );
}
