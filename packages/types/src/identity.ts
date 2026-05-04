// packages/types/src/identity.ts
// Identity map entry + context bundle assembled by loadContext for generation.

import type { Platform, PersonId } from "./ids.js";
import type { Fact } from "./facts.js";

export interface IdentityMapEntry {
  platform: Platform;
  handle: string;
  person_id: PersonId;
  linked_at: string;
}

export interface PlatformState {
  schema_version: number;
  last_seen: string | null;
  msg_count: number;
  current_mood: string | null;
  last_topic: string | null;
}

export interface PersonContextSnapshot {
  facts: Fact[];
  likes_md: string; // raw markdown content with both sections
  dislikes_md: string;
  boundaries_md: string;
  timeline_recent: string[]; // tail entries
}

export interface ContextBundle {
  person_id: PersonId;
  identities: IdentityMapEntry[];
  person: PersonContextSnapshot;
  platform_state: PlatformState;
  recent_messages: Array<{ ts: string; dir: "in" | "out"; text: string }>;
  reactivation_mode: boolean; // true if last_seen > 7 days
}
