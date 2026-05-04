// packages/types/src/memory.ts
// Operator-authored character self-knowledge. Distinct from per-user memory (Phase 3).

export type MemoryCategory =
  | "personality"
  | "preferences"
  | "relationships"
  | "backstory_beats"
  | "skills"
  | "fears"
  | "goals"
  | "other";

export interface MemoryEntry {
  id: string; // ULID, prefix "mem_"
  category: MemoryCategory;
  key: string; // 1-100 chars
  value: string; // 1-1000 chars
  context?: string; // optional 0-500 chars
  include_in_persona_md: boolean;
  created_at: string;
  updated_at: string;
}
