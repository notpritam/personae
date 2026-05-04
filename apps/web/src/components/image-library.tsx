// apps/web/src/components/image-library.tsx
// Self-contained grid + uploader for an avatar's image assets. Multipart upload
// goes through api.addAsset; thumbnails resolve via api.assetBytesUrl.

import { useEffect, useRef, useState, type ReactElement } from "react";
import type { AssetCategory, AssetMeta } from "@personae/types";
import { api } from "../lib/api.js";

const CATEGORY_OPTIONS: ReadonlyArray<AssetCategory> = ["face", "full_body", "location", "activity", "other"];

const CATEGORY_DISPLAY: Record<AssetCategory, string> = {
  face: "Face",
  full_body: "Full body",
  location: "Location",
  activity: "Activity",
  other: "Other",
};

const ACCEPT = "image/jpeg,image/png,image/webp";
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB cap to match backend expectations.

interface ImageLibraryProps {
  avatarName: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function ImageLibrary({ avatarName }: ImageLibraryProps): ReactElement {
  const [assets, setAssets] = useState<AssetMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [showUpload, setShowUpload] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState<AssetCategory>("face");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refetch = async (): Promise<void> => {
    setLoading(true);
    setListError(null);
    try {
      const list = await api.listAssets(avatarName);
      setAssets(list);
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

  const resetForm = (): void => {
    setFile(null);
    setCategory("face");
    setDescription("");
    setUploadError(null);
    if (fileInputRef.current !== null) fileInputRef.current.value = "";
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const picked = e.target.files?.[0];
    if (picked === undefined) {
      setFile(null);
      return;
    }
    setFile(picked);
    setUploadError(null);
  };

  const onUpload = async (): Promise<void> => {
    if (file === null) {
      setUploadError("Pick a file first.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setUploadError(`File too big: ${formatBytes(file.size)} (cap ${formatBytes(MAX_BYTES)}).`);
      return;
    }
    setSubmitting(true);
    setUploadError(null);
    try {
      const input: Parameters<typeof api.addAsset>[1] = { file, category };
      if (description.length > 0) input.description = description;
      await api.addAsset(avatarName, input);
      setShowUpload(false);
      resetForm();
      await refetch();
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const onDelete = async (id: string): Promise<void> => {
    if (!confirm("Delete this image?")) return;
    try {
      await api.deleteAsset(avatarName, id);
      await refetch();
    } catch (e) {
      setListError(e instanceof Error ? e.message : String(e));
    }
  };

  const fileTooBig = file !== null && file.size > MAX_BYTES;

  return (
    <div className="space-y-4">
      <header className="flex justify-between items-center">
        <h2 className="text-lg font-semibold">Image library</h2>
        <button
          onClick={() => setShowUpload(true)}
          className="px-3 py-1 bg-blue-600 text-white rounded text-sm"
          disabled={showUpload}
        >
          + Upload
        </button>
      </header>
      {showUpload && (
        <div className="p-4 border rounded bg-gray-50 space-y-3">
          <label className="block">
            <span className="block text-sm font-medium">Image (JPEG / PNG / WebP)</span>
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPT}
              className="mt-1 block w-full text-sm"
              onChange={onFileChange}
            />
            {file !== null && (
              <span className={`mt-1 block text-xs ${fileTooBig ? "text-red-600" : "text-gray-500"}`}>
                {file.name} — {formatBytes(file.size)} / {formatBytes(MAX_BYTES)} cap
              </span>
            )}
          </label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-sm font-medium">Category</span>
              <select
                className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white"
                value={category}
                onChange={(e) => setCategory(e.target.value as AssetCategory)}
              >
                {CATEGORY_OPTIONS.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_DISPLAY[cat]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block text-sm font-medium">Description (optional)</span>
              <input
                type="text"
                className="mt-1 w-full border rounded px-3 py-2 text-sm"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
          </div>
          {uploadError !== null && (
            <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">
              {uploadError}
            </div>
          )}
          <div className="flex gap-2">
            <button
              className="px-3 py-1 bg-blue-600 text-white rounded text-sm disabled:bg-gray-300"
              onClick={() => void onUpload()}
              disabled={submitting || file === null || fileTooBig}
            >
              {submitting ? "Uploading…" : "Upload"}
            </button>
            <button
              className="px-3 py-1 border rounded text-sm"
              onClick={() => {
                setShowUpload(false);
                resetForm();
              }}
              disabled={submitting}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {listError !== null && (
        <div className="p-2 border border-red-300 rounded bg-red-50 text-xs text-red-700">{listError}</div>
      )}
      {loading && <p className="text-gray-500 text-sm">loading…</p>}
      {assets.length === 0 && !loading && <p className="text-gray-500 italic text-sm">No images yet.</p>}
      {assets.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {assets.map((asset) => (
            <div key={asset.id} className="border rounded overflow-hidden bg-white">
              <img
                src={api.assetBytesUrl(avatarName, asset.id)}
                alt={asset.description ?? asset.filename}
                className="w-full h-32 object-cover"
              />
              <div className="p-2 text-xs space-y-1">
                <span className="inline-block px-2 py-0.5 bg-gray-100 rounded">
                  {CATEGORY_DISPLAY[asset.category]}
                </span>
                <p className="text-gray-500">{formatBytes(asset.byte_size)}</p>
                {asset.description !== undefined && asset.description.length > 0 && (
                  <p className="text-gray-600 line-clamp-2">{asset.description}</p>
                )}
                <button onClick={() => void onDelete(asset.id)} className="text-red-600 hover:underline">
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
