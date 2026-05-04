// apps/web/src/components/post-composer.tsx
// Self-contained editor for an avatar's post drafts. Loads existing posts and
// the asset library on mount; the new-draft form picks an image from the
// library (no upload here — operators add assets in the Images tab) and writes
// caption + status. Inline edit/delete on each existing draft.

import { useEffect, useMemo, useState, type ReactElement } from "react";
import type { AssetMeta, PostDraft, PostStatus } from "@personae/types";
import { api } from "../lib/api.js";

interface PostComposerProps {
  avatarName: string;
}

const SELECTABLE_STATUSES: ReadonlyArray<Extract<PostStatus, "draft" | "queued">> = ["draft", "queued"];

const STATUS_DISPLAY: Record<PostStatus, string> = {
  draft: "Draft",
  queued: "Queued",
  posted: "Posted",
  discarded: "Discarded",
};

function statusBadgeClass(s: PostStatus): string {
  return {
    draft: "bg-gray-100 text-gray-700",
    queued: "bg-blue-100 text-blue-700",
    posted: "bg-green-100 text-green-700",
    discarded: "bg-red-100 text-red-700",
  }[s];
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

interface DraftFormValues {
  asset_id: string | null;
  caption: string;
  status: Extract<PostStatus, "draft" | "queued">;
}

const EMPTY_FORM: DraftFormValues = { asset_id: null, caption: "", status: "draft" };

function toFormValues(post: PostDraft): DraftFormValues {
  // Posts already in `posted`/`discarded` shouldn't be editable here, but if
  // they are, fall back to "draft" so the radio render is safe.
  const status: Extract<PostStatus, "draft" | "queued"> = post.status === "queued" ? "queued" : "draft";
  return { asset_id: post.asset_id, caption: post.caption, status };
}

interface DraftFormProps {
  avatarName: string;
  assets: AssetMeta[];
  initial?: DraftFormValues;
  submitting: boolean;
  error: string | null;
  onSave: (values: DraftFormValues) => void;
  onCancel: () => void;
}

function DraftForm({
  avatarName,
  assets,
  initial,
  submitting,
  error,
  onSave,
  onCancel,
}: DraftFormProps): ReactElement {
  const [values, setValues] = useState<DraftFormValues>(initial ?? EMPTY_FORM);
  const captionOk = values.caption.length <= 3000;
  const canSave = captionOk && !submitting;

  return (
    <div className="p-4 border rounded bg-gray-50 space-y-3">
      <div>
        <span className="block text-sm font-medium">Image (optional)</span>
        {assets.length === 0 ? (
          <p className="mt-1 text-xs text-gray-500 italic">
            No images uploaded yet. Add some in the Images tab.
          </p>
        ) : (
          <div className="mt-2 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setValues({ ...values, asset_id: null })}
              className={`border-2 rounded h-24 flex items-center justify-center text-xs text-gray-500 ${
                values.asset_id === null ? "border-blue-600" : "border-transparent hover:border-gray-300"
              }`}
            >
              No image
            </button>
            {assets.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setValues({ ...values, asset_id: a.id })}
                className={`border-2 rounded overflow-hidden ${
                  values.asset_id === a.id ? "border-blue-600" : "border-transparent hover:border-gray-300"
                }`}
              >
                <img
                  src={api.assetBytesUrl(avatarName, a.id)}
                  alt={a.description ?? a.filename}
                  className="w-full h-24 object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </div>
      <label className="block">
        <span className="block text-sm font-medium">Caption (0-3000)</span>
        <textarea
          rows={4}
          maxLength={3000}
          className="mt-1 w-full border rounded px-3 py-2 text-sm"
          value={values.caption}
          onChange={(e) => setValues({ ...values, caption: e.target.value })}
        />
      </label>
      <fieldset>
        <span className="block text-sm font-medium">Status</span>
        <div className="mt-1 flex gap-4">
          {SELECTABLE_STATUSES.map((s) => (
            <label key={s} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="post-status"
                value={s}
                checked={values.status === s}
                onChange={() => setValues({ ...values, status: s })}
              />
              <span>{STATUS_DISPLAY[s]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error !== null && (
        <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">{error}</div>
      )}
      <div className="flex gap-2">
        <button
          className="px-3 py-1 bg-blue-600 text-white rounded text-sm disabled:bg-gray-300"
          onClick={() => onSave(values)}
          disabled={!canSave}
        >
          {submitting ? "Saving…" : "Save"}
        </button>
        <button className="px-3 py-1 border rounded text-sm" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
      </div>
    </div>
  );
}

interface PostRowProps {
  avatarName: string;
  post: PostDraft;
  onEdit: () => void;
  onDelete: () => void;
}

function PostRow({ avatarName, post, onEdit, onDelete }: PostRowProps): ReactElement {
  return (
    <li className="py-3 flex gap-3">
      <div className="w-24 h-24 flex-shrink-0 border rounded overflow-hidden bg-gray-50 flex items-center justify-center text-xs text-gray-400">
        {post.asset_id !== null ? (
          <img
            src={api.assetBytesUrl(avatarName, post.asset_id)}
            alt=""
            className="w-full h-full object-cover"
          />
        ) : (
          <span>no image</span>
        )}
      </div>
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-xs px-2 py-0.5 rounded ${statusBadgeClass(post.status)}`}>
            {STATUS_DISPLAY[post.status]}
          </span>
          <span className="text-xs text-gray-500">{formatTimestamp(post.created_at)}</span>
        </div>
        {post.caption.length > 0 ? (
          <p className="text-sm text-gray-700 whitespace-pre-wrap">{post.caption}</p>
        ) : (
          <p className="text-sm text-gray-400 italic">(no caption)</p>
        )}
        <div className="flex gap-3 text-xs">
          <button className="text-blue-600 hover:underline" onClick={onEdit}>
            Edit
          </button>
          <button className="text-red-600 hover:underline" onClick={onDelete}>
            Delete
          </button>
        </div>
      </div>
    </li>
  );
}

export function PostComposer({ avatarName }: PostComposerProps): ReactElement {
  const [posts, setPosts] = useState<PostDraft[]>([]);
  const [assets, setAssets] = useState<AssetMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const refetch = async (): Promise<void> => {
    setLoading(true);
    setListError(null);
    try {
      const [postList, assetList] = await Promise.all([
        api.listPosts(avatarName),
        api.listAssets(avatarName),
      ]);
      setPosts(postList);
      setAssets(assetList);
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatarName]);

  const sortedPosts = useMemo(
    () => [...posts].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    [posts],
  );

  const onAdd = async (values: DraftFormValues): Promise<void> => {
    setSubmitting(true);
    setFormError(null);
    try {
      const input: Parameters<typeof api.addPost>[1] = {
        caption: values.caption,
        status: values.status,
      };
      if (values.asset_id !== null) input.asset_id = values.asset_id;
      await api.addPost(avatarName, input);
      setShowAdd(false);
      await refetch();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const onUpdate = async (id: number, values: DraftFormValues): Promise<void> => {
    setSubmitting(true);
    setFormError(null);
    try {
      await api.updatePost(avatarName, id, {
        asset_id: values.asset_id,
        caption: values.caption,
        status: values.status,
      });
      setEditingId(null);
      await refetch();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const onDelete = async (id: number): Promise<void> => {
    if (!confirm("Delete this post draft?")) return;
    try {
      await api.deletePost(avatarName, id);
      await refetch();
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="space-y-4">
      <header className="flex justify-between items-center">
        <h2 className="text-lg font-semibold">Posts</h2>
        <button
          onClick={() => {
            setShowAdd(true);
            setEditingId(null);
            setFormError(null);
          }}
          className="px-3 py-1 bg-blue-600 text-white rounded text-sm"
          disabled={showAdd}
        >
          + New draft
        </button>
      </header>
      {showAdd && (
        <DraftForm
          avatarName={avatarName}
          assets={assets}
          submitting={submitting}
          error={formError}
          onSave={(v) => void onAdd(v)}
          onCancel={() => {
            setShowAdd(false);
            setFormError(null);
          }}
        />
      )}
      {listError !== null && (
        <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">{listError}</div>
      )}
      {loading && <p className="text-gray-500 text-sm">loading…</p>}
      {posts.length === 0 && !loading && <p className="text-gray-500 italic text-sm">No post drafts yet.</p>}
      {posts.length > 0 && (
        <ul className="divide-y border-t border-b">
          {sortedPosts.map((post) =>
            editingId === post.id ? (
              <li key={post.id} className="py-3">
                <DraftForm
                  avatarName={avatarName}
                  assets={assets}
                  initial={toFormValues(post)}
                  submitting={submitting}
                  error={formError}
                  onSave={(v) => void onUpdate(post.id, v)}
                  onCancel={() => {
                    setEditingId(null);
                    setFormError(null);
                  }}
                />
              </li>
            ) : (
              <PostRow
                key={post.id}
                avatarName={avatarName}
                post={post}
                onEdit={() => {
                  setEditingId(post.id);
                  setShowAdd(false);
                  setFormError(null);
                }}
                onDelete={() => void onDelete(post.id)}
              />
            ),
          )}
        </ul>
      )}
    </div>
  );
}
