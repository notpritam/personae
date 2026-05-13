// apps/web/src/routes/scraped-post-detail.tsx
// P1 post detail. Two-column layout — left shows media + caption + stats
// + operator context.md editor; right is a placeholder for the comments
// list that lands in P2.

import { useEffect, useState, type ReactElement } from "react";
import { Link, useParams } from "react-router-dom";
import { useAppShell } from "../components/app-shell.js";
import { api, type ScrapedCommentRow, type ScrapedPostMeta } from "../lib/api.js";
import { cn } from "../lib/cn.js";

export function ScrapedPostDetail(): ReactElement {
  const { selectedAvatar } = useAppShell();
  const { post_id } = useParams<{ post_id: string }>();
  const [meta, setMeta] = useState<ScrapedPostMeta | null>(null);
  const [context, setContext] = useState<string>("");
  const [contextDraft, setContextDraft] = useState<string>("");
  const [comments, setComments] = useState<ScrapedCommentRow[]>([]);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    if (selectedAvatar === null || post_id === undefined) return;
    let cancelled = false;
    setLoaded(false);
    api
      .getScrapedPost(selectedAvatar, post_id)
      .then((r) => {
        if (cancelled) return;
        setMeta(r.meta);
        setContext(r.context);
        setContextDraft(r.context);
        setLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setLoaded(true);
      });
    return (): void => {
      cancelled = true;
    };
  }, [selectedAvatar, post_id]);

  useEffect(() => {
    if (selectedAvatar === null || post_id === undefined) return;
    let cancelled = false;
    const fetchOnce = (): void => {
      api
        .getScrapedPostComments(selectedAvatar, post_id)
        .then((list) => {
          if (cancelled) return;
          setComments(list);
          setCommentsLoaded(true);
        })
        .catch(() => {
          if (cancelled) return;
          setCommentsLoaded(true);
        });
    };
    fetchOnce();
    const id = setInterval(fetchOnce, 30_000);
    return (): void => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selectedAvatar, post_id]);

  const saveContext = async (): Promise<void> => {
    if (selectedAvatar === null || post_id === undefined || saving) return;
    setSaving(true);
    try {
      await api.putScrapedPostContext(selectedAvatar, post_id, contextDraft);
      setContext(contextDraft);
      setSavedAt(Date.now());
    } finally {
      setSaving(false);
    }
  };

  if (selectedAvatar === null) return <div className="p-8 text-sm text-gray-500">Pick a persona first.</div>;
  if (!loaded) return <div className="p-8 text-sm text-gray-500">loading…</div>;
  if (meta === null)
    return (
      <div className="p-8">
        <Link to="/posts" className="text-sm text-blue-600 hover:underline">
          ← Back to posts
        </Link>
        <div className="text-sm text-red-600 mt-4">Post not found.</div>
      </div>
    );

  const dirty = contextDraft !== context;

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-8 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <Link to="/posts" className="text-sm text-gray-600 hover:text-gray-900">
            ← Posts
          </Link>
          <div className="flex items-center gap-2">
            <RefreshButton
              label="Refresh"
              onClick={() => api.refreshScrapedPost(selectedAvatar, meta.post_id)}
            />
            <RefreshButton
              label="Deep validate"
              onClick={() => api.deepRefreshScrapedPost(selectedAvatar, meta.post_id)}
            />
            <RefreshButton
              label="Archive"
              onClick={async () => {
                if (
                  !confirm(
                    "Hide this post from the active list? Comments stay on disk; toggle 'Archived' filter to find it again.",
                  )
                ) {
                  throw new Error("cancelled");
                }
                await api.archiveScrapedPost(selectedAvatar, meta.post_id);
              }}
            />
            {meta.post_url !== null && (
              <a
                href={meta.post_url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-blue-600 hover:underline"
              >
                Open on Instagram ↗
              </a>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-8 py-6 grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-6">
        <div className="space-y-4">
          <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
            <div className="aspect-square bg-gray-100 relative">
              {meta.media_url !== null && (meta.media_type === "reel" || meta.media_type === "video") ? (
                <video
                  src={meta.media_url}
                  controls
                  className="absolute inset-0 w-full h-full object-cover"
                />
              ) : meta.thumbnail_url !== null || meta.media_url !== null ? (
                <img
                  src={meta.media_url ?? meta.thumbnail_url ?? undefined}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center text-gray-400 text-xs">
                  no media
                </div>
              )}
            </div>
            <div className="p-4">
              <div className="text-sm text-gray-900 mb-2 whitespace-pre-wrap">
                {meta.caption || "(no caption)"}
              </div>
              <div className="flex items-center gap-4 text-xs text-gray-500">
                <span>❤️ {meta.likes_count.toLocaleString()}</span>
                <span>💬 {meta.comments_count.toLocaleString()}</span>
                <span>{meta.posted_at_text || "—"}</span>
              </div>
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded-lg p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-gray-900">Operator context</h2>
              <div className="flex items-center gap-2">
                {savedAt !== null && Date.now() - savedAt < 3000 && (
                  <span className="text-[11px] text-emerald-700">saved</span>
                )}
                <button
                  onClick={() => void saveContext()}
                  disabled={!dirty || saving}
                  className="text-xs px-3 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed"
                >
                  {saving ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
            <p className="text-xs text-gray-500 mb-2">
              What this post is about and how you want replies to land. Loaded into the comment-reply prompt
              when P4 ships.
            </p>
            <textarea
              value={contextDraft}
              onChange={(e) => setContextDraft(e.target.value)}
              placeholder="e.g. 'This post is sponsored for Brand X — don't reply with anything that could be read as endorsement. Engage warmly, mirror energy, never imply meet-ups.'"
              className="w-full border border-gray-300 rounded px-3 py-2 text-sm h-48 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
            />
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-white border border-gray-200 rounded-lg p-4">
            <h2 className="text-sm font-semibold text-gray-900 mb-1">Comments</h2>
            <p className="text-xs text-gray-500">
              Coming in P2: per-post comment scraping. The crawler will open this post in a worker tab, scrape
              the full comments thread, and stage 5-candidate replies for each new comment in the approvals
              queue.
            </p>
          </div>

          <div className="bg-white border border-gray-200 rounded-lg p-4">
            <h2 className="text-sm font-semibold text-gray-900 mb-2">Scrape state</h2>
            <dl className="text-xs text-gray-600 space-y-1">
              <div className="flex justify-between">
                <dt>post_id</dt>
                <dd className="font-mono">{meta.post_id}</dd>
              </div>
              <div className="flex justify-between">
                <dt>first scraped</dt>
                <dd>{meta.first_scraped_at}</dd>
              </div>
              <div className="flex justify-between">
                <dt>last scraped</dt>
                <dd>{meta.last_scraped_at}</dd>
              </div>
              <div className="flex justify-between">
                <dt>media type</dt>
                <dd>{meta.media_type}</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}

function RefreshButton({ label, onClick }: { label: string; onClick: () => Promise<unknown> }): ReactElement {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const handle = async (): Promise<void> => {
    if (busy) return;
    setErr(null);
    setBusy(true);
    try {
      await onClick();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      // 3s lockout matches the inbox refresh buttons.
      setTimeout(() => setBusy(false), 3_000);
    }
  };
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => void handle()}
        disabled={busy}
        className="text-xs px-2 py-1 rounded border border-gray-200 hover:bg-gray-50 disabled:opacity-50 inline-flex items-center gap-1.5"
      >
        {busy && (
          <span
            aria-hidden
            className="inline-block w-3 h-3 rounded-full border-2 border-gray-300 border-t-gray-600 animate-spin"
          />
        )}
        <span>{label}</span>
      </button>
      {err !== null && <span className="text-[11px] text-red-500">{err}</span>}
    </div>
  );
}

function CommentRow({ comment }: { comment: ScrapedCommentRow }): ReactElement {
  const ts = new Date(comment.utime * 1000);
  return (
    <li className="px-4 py-3 flex gap-3">
      {comment.commenter_avatar_url !== undefined ? (
        <img
          src={comment.commenter_avatar_url}
          alt=""
          className="w-8 h-8 rounded-full flex-shrink-0 bg-gray-200 object-cover"
          referrerPolicy="no-referrer"
        />
      ) : (
        <div className="w-8 h-8 rounded-full flex-shrink-0 bg-gradient-to-br from-gray-300 to-gray-400 flex items-center justify-center text-white text-xs font-medium">
          {comment.commenter_handle.charAt(0).toUpperCase()}
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-gray-900">@{comment.commenter_handle}</span>
          <span className="text-[11px] text-gray-400">{ts.toLocaleString()}</span>
          {comment.status !== "pending" && (
            <span
              className={cn(
                "text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded",
                comment.status === "replied" && "bg-emerald-100 text-emerald-700",
                comment.status === "dismissed" && "bg-gray-200 text-gray-700",
                comment.status === "skipped" && "bg-amber-100 text-amber-700",
                comment.status === "stale" && "bg-gray-100 text-gray-500",
              )}
            >
              {comment.status}
            </span>
          )}
        </div>
        <div className="text-sm text-gray-800 whitespace-pre-wrap mt-0.5">{comment.text || "(empty)"}</div>
        {comment.likes_count > 0 && (
          <div className="text-[11px] text-gray-500 mt-0.5">❤️ {comment.likes_count}</div>
        )}
      </div>
    </li>
  );
}
