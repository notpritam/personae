// packages/persona/src/assets.ts
// Image library — files in avatars/<name>/assets/, metadata in assets/index.jsonl.

import { existsSync } from "node:fs";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import type { AssetCategory, AssetMeta } from "@personae/types";
import { atomicWrite } from "./atomic-write.js";
import { assetFilePath, assetsDir, assetsIndexPath } from "./workspace.js";

const ID_PREFIX = "ast_";
const MAX_BYTES = 5 * 1024 * 1024; // 5MB

export type AllowedMime = "image/jpeg" | "image/png" | "image/webp";
const ALLOWED_MIMES: readonly AllowedMime[] = ["image/jpeg", "image/png", "image/webp"];
const VALID_CATEGORIES: readonly AssetCategory[] = ["face", "full_body", "location", "activity", "other"];

const EXT_BY_MIME: Record<AllowedMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function newId(): string {
  const time = Date.now().toString(36).padStart(8, "0");
  const rand = Array.from({ length: 14 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
  return ID_PREFIX + (time + rand).slice(0, 22);
}

export interface AssetUpload {
  originalFilename: string;
  mimeType: AllowedMime;
  bytes: Buffer;
  category: AssetCategory;
  description?: string;
}

async function readIndex(name: string): Promise<AssetMeta[]> {
  const path = assetsIndexPath(name);
  if (!existsSync(path)) return [];
  const raw = await readFile(path, "utf8");
  return raw
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as AssetMeta);
}

async function writeIndex(name: string, entries: AssetMeta[]): Promise<void> {
  const path = assetsIndexPath(name);
  await mkdir(assetsDir(name), { recursive: true });
  const content = entries.map((e) => JSON.stringify(e)).join("\n") + (entries.length > 0 ? "\n" : "");
  await atomicWrite(path, content);
}

export async function listAssets(name: string): Promise<AssetMeta[]> {
  return readIndex(name);
}

export async function addAsset(name: string, upload: AssetUpload): Promise<AssetMeta> {
  if (!ALLOWED_MIMES.includes(upload.mimeType)) {
    throw new Error(`unsupported mime type: ${upload.mimeType}`);
  }
  if (!VALID_CATEGORIES.includes(upload.category)) {
    throw new Error(`invalid category: ${upload.category}`);
  }
  if (upload.bytes.length > MAX_BYTES) {
    throw new Error(`asset exceeds 5MB cap (${upload.bytes.length} bytes)`);
  }
  if (upload.description !== undefined && upload.description.length > 500) {
    throw new Error("description must be 0-500 chars");
  }
  await mkdir(assetsDir(name), { recursive: true });
  const id = newId();
  const ext = EXT_BY_MIME[upload.mimeType];
  const filename = `${id}.${ext}`;
  await writeFile(assetFilePath(name, filename), upload.bytes);
  const meta: AssetMeta = {
    id,
    filename,
    mime_type: upload.mimeType,
    byte_size: upload.bytes.length,
    category: upload.category,
    uploaded_at: new Date().toISOString(),
    ...(upload.description !== undefined ? { description: upload.description } : {}),
  };
  const all = await readIndex(name);
  await writeIndex(name, [...all, meta]);
  return meta;
}

export async function deleteAsset(name: string, id: string): Promise<void> {
  const all = await readIndex(name);
  const idx = all.findIndex((e) => e.id === id);
  if (idx === -1) throw new Error(`asset ${id} not found`);
  const meta = all[idx]!;
  await unlink(assetFilePath(name, meta.filename)).catch(() => {});
  await writeIndex(
    name,
    all.filter((e) => e.id !== id),
  );
}

export async function getAssetBytes(
  name: string,
  id: string,
): Promise<{ bytes: Buffer; mimeType: string } | null> {
  const all = await readIndex(name);
  const meta = all.find((e) => e.id === id);
  if (meta === undefined) return null;
  const path = assetFilePath(name, meta.filename);
  if (!existsSync(path)) return null;
  const bytes = await readFile(path);
  return { bytes, mimeType: meta.mime_type };
}
