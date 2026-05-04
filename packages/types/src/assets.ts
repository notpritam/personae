// packages/types/src/assets.ts
// Image library metadata. Files live in avatars/<name>/assets/<id>.<ext>.

export type AssetCategory = "face" | "full_body" | "location" | "activity" | "other";

export interface AssetMeta {
  id: string; // ULID, prefix "ast_"
  filename: string; // <id>.<ext> on disk
  mime_type: string; // "image/jpeg" | "image/png" | "image/webp"
  byte_size: number;
  category: AssetCategory;
  description?: string;
  uploaded_at: string;
}
