// packages/types/src/state.ts
// Daily-state snapshot for an avatar (current mood, activity, location).

export interface AvatarState {
  schema_version: number;
  mood: string | null; // freeform short, e.g. "anxious", "excited"
  activity: string | null;
  location: string | null;
  last_updated: string; // ISO-8601 UTC
}
