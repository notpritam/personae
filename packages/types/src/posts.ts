// packages/types/src/posts.ts
// Post drafts. Phase 2 supports `draft` and `queued`; `posted` lights up in Phase 6.

export type PostStatus = "draft" | "queued" | "posted" | "discarded";

export interface PostDraft {
  id: number; // SQLite autoincrement
  avatar_id: string;
  asset_id: string | null; // optional image reference
  caption: string; // 0-3000 chars
  status: PostStatus;
  created_at: string;
  scheduled_at: string | null;
  posted_at: string | null;
}
