// packages/types/src/events.ts
// Life-event records on the avatar's timeline. Authored by operator.

export interface Event {
  id: string; // ULID, prefix "evt_"
  date: string; // ISO date (YYYY-MM-DD) or ISO datetime
  title: string; // 1-120 chars
  description: string; // 0-2000 chars
  location?: string;
  asset_id?: string; // optional reference to an image in assets/
  mood_at_time?: string;
  include_in_persona_md: boolean; // when true, render-persona.ts inserts this into persona.md AUTO block
  created_at: string; // ISO-8601 UTC
  updated_at: string;
}
