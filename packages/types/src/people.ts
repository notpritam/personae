// packages/types/src/people.ts
// Per-person record types — identities.json plus the markdown sub-files.

import type { Platform, PersonId } from "./ids.js";

export interface IdentitiesJson {
  person_id: PersonId;
  identities: Array<{ platform: Platform; handle: string; linked_at: string }>;
  display_name?: string; // operator-curated; optional
  notes?: string; // freeform operator note; not used by generation
}

export interface MergeReport {
  survivor: PersonId;
  loser: PersonId;
  ts: string;
  conflicts_resolved: Array<{
    k: string;
    chosen: string;
    rule:
      | "operator"
      | "normalization-equality"
      | "subset-survivor"
      | "subset-loser"
      | "abbreviation-expansion"
      | "stated-supersedes-inferred";
  }>;
  facts_merged: number;
  files_concatenated: string[];
  archived_to: string; // people/_merged/<loser>_into_<survivor>_<ts>/
}

export type AutoResolveLevel = "strict" | "default" | "aggressive";
