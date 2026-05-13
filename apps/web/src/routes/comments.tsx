// apps/web/src/routes/comments.tsx
// Flat firehose view of every scraped comment across every post. The
// "what did I get?" overview — recent-first, with the post thumbnail +
// caption snippet so each row carries its own context. Click the post
// thumb to jump to the post detail (where the operator will eventually
// pick a 5-candidate reply once P4 lands).

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { Link } from "react-router-dom";
import { useAppShell } from "../components/app-shell.js";
import { api, type FlatCommentRow } from "../lib/api.js";
import { cn } from "../lib/cn.js";

type StatusFilter = "all" | "pending" | "replied" | "dismissed";

const FILTERS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "replied", label: "Replied" },
  { key: "dismissed", label: "Dismissed" },
];

function relativeTime(utime: number): string {
  const diffSec = Math.round(Date.now() / 1000 - utime);
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.round(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.round(diffSec / 3600)}h ago`;
  return `${Math.round(diffSec / 86_400)}d ago`;
}

export function Comments(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const [rows, setRows] = useState<FlatCommentRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (selectedAvatar === null) {
      setRows([]);
      setLoaded(true);
      return;
    }
    let cancelled = false;
    setLoaded(false);
    const fetchOnce = (): void => {
      api
        .listAllComments(selectedAvatar, { limit: 300 })
        .then((list) => {
          if (cancelled) return;
          // Equality check so the 10s poll doesn't reflow when nothing changed.
          setRows((prev) => {
            if (prev.length !== list.length) return list;
            for (let i = 0; i < prev.length; i++) {
              if (prev[i]!.comment_id !== list[i]!.comment_id) return list;
              if (prev[i]!.status !== list[i]!.status) return list;
              if (prev[i]!.likes_count !== list[i]!.likes_count) return list;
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
    const id = setInterval(fetchOnce, 10_000);
    return (): void => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selectedAvatar]);

  const counts = useMemo(() => {
    const c = { pending: 0, replied: 0, dismissed: 0, total: rows.length };
    for (const r of rows) {
      if (r.status === "pending") c.pending++;
      else if (r.status === "replied") c.replied++;
      else if (r.status === "dismissed") c.dismissed++;
    }
    return c;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter !== "all" && r.status !== filter) return false;
      if (q.length === 0) return true;
      if ((r.text_preview ?? "").toLowerCase().includes(q)) return true;
      if (r.commenter_handle.toLowerCase().includes(q)) return true;
      if ((r.post_caption ?? "").toLowerCase().includes(q)) return true;
      return false;
    });
  }, [rows, filter, search]);

  if (selectedAvatar === null) {
    return <div className="p-8 text-sm text-gray-500">Pick a persona first.</div>;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-8 py-5">
        <div className="max-w-4xl mx-auto flex items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-gray-900">Comments</h1>
            <p className="text-sm text-gray-500 mt-1">
              Every comment scraped from your posts, recent first. {counts.total} total · {counts.pending}{" "}
              pending · {counts.replied} replied
            </p>
          </div>
          <input
            type="search"
            placeholder="Search text / handle / caption…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="border border-gray-300 rounded px-3 py-1.5 text-sm w-72 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div className="max-w-4xl mx-auto flex gap-2 mt-3">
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

      <div className="max-w-4xl mx-auto px-8 py-6 space-y-2">
        {!loaded ? (
          <div className="text-sm text-gray-500 italic">loading…</div>
        ) : filtered.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-lg p-8 text-center">
            <div className="text-sm text-gray-700 mb-1">No comments yet.</div>
            <div className="text-xs text-gray-500">
              The crawler scrapes every post sequentially after each post-list pass. Wait ~1 minute after
              enabling the extension, or open the{" "}
              <Link to="/posts" className="text-blue-600 hover:underline">
                Posts
              </Link>{" "}
              page and click Refresh inbox.
            </div>
          </div>
        ) : (
          filtered.map((r) => <CommentCard key={r.comment_id} row={r} />)
        )}
      </div>
    </div>
  );
}

function CommentCard({ row }: { row: FlatCommentRow }): ReactElement {
  const thumb = row.post_thumbnail_url ?? row.post_media_url;
  const isVideo = row.post_media_type === "reel" || row.post_media_type === "video";
  return (
    <Link
      to={`/posts/${encodeURIComponent(row.post_id)}`}
      className="bg-white border border-gray-200 rounded-lg px-4 py-3 flex gap-3 hover:border-gray-300 hover:shadow-sm transition-shadow"
    >
      {/* Post thumbnail anchor */}
      <div className="w-12 h-12 rounded bg-gray-100 flex-shrink-0 overflow-hidden relative">
        {thumb !== null && !isVideo ? (
          <img
            src={thumb}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : thumb !== null ? (
          <video
            src={thumb}
            muted
            playsInline
            preload="metadata"
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center text-[10px] text-gray-400">
            post
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium text-gray-900">@{row.commenter_handle}</span>
          <span className="text-[11px] text-gray-400">{relativeTime(row.utime)}</span>
          {row.status !== "pending" && (
            <span
              className={cn(
                "text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded",
                row.status === "replied" && "bg-emerald-100 text-emerald-700",
                row.status === "dismissed" && "bg-gray-200 text-gray-700",
                row.status === "skipped" && "bg-amber-100 text-amber-700",
                row.status === "stale" && "bg-gray-100 text-gray-500",
              )}
            >
              {row.status}
            </span>
          )}
          {row.likes_count > 0 && <span className="text-[11px] text-gray-500">❤️ {row.likes_count}</span>}
        </div>
        <div className="text-sm text-gray-800 mt-0.5 whitespace-pre-wrap break-words">
          {row.text_preview || "(empty)"}
        </div>
        {row.post_caption !== null && (
          <div className="text-[11px] text-gray-500 mt-1 truncate">
            on: <span className="italic">{row.post_caption}</span>
          </div>
        )}
      </div>
    </Link>
  );
}
